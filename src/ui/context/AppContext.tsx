import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { requestDriveAccessToken } from '../../adapters/web/GoogleIdentityAuth';
import { IndexedDbStorage } from '../../adapters/web/IndexedDbStorage';
import { WebLocalAiRuntime } from '../../adapters/web/WebLocalAiRuntime';
import { WebPlayer } from '../../adapters/web/WebPlayer';
import { WebRecorder } from '../../adapters/web/WebRecorder';
import { WebSpeechRecognizer } from '../../adapters/web/WebSpeechRecognizer';
import {
  createAiClient,
  getProviderBadgeLabel,
  isProviderConfigured,
} from '../../core/ai/clientFactory';
import { AiTtsSynthesizer, resolveAiTtsConfig } from '../../core/ai/ttsSynthesizer';
import {
  createBackupPayload,
  mergeBackupBatch,
  pickPartialPreferences,
  prepareRestoreSnapshot,
  serializeBackup,
  type BackupImportItem,
} from '../../core/backup/backup';
import {
  clearCustomScenarioTombstone,
  clearPhraseTombstone,
  clearSessionTombstone,
  createEmptyTombstones,
  pruneTombstones,
  recordCustomScenarioDeletion,
  recordPhraseDeletion,
  recordSessionDeletion,
} from '../../core/backup/tombstones';
import {
  DEFAULT_GEMINI_BASE_URL,
  type AiConversationClient,
} from '../../core/gemini/client';
import {
  getDriveScopeUrl,
  overwriteGoogleDriveWithLocal,
  syncWithGoogleDrive,
} from '../../core/sync/driveSync';
import type { SentenceTutorTarget } from '../../core/tutor/sentenceTutor';
import { recordReviewOutcome, upsertPhrase } from '../../core/phrasebook/phrasebook';
import { createSampleStarterPhrases } from '../../core/scenarios/scenarios';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type DeletionTombstones,
  type PhraseItem,
  type ReviewRating,
  type Scenario,
  type SessionRecord,
} from '../../core/types';
import { AppContext, type AppContextValue } from './appContextStore';

const GEMINI_API_BASE_URLS = import.meta.env.DEV
  ? ['/api/gemini', DEFAULT_GEMINI_BASE_URL]
  : [DEFAULT_GEMINI_BASE_URL];

export function AppProvider({ children }: { children: ReactNode }) {
  const [adapters] = useState(() => ({
    recorder: new WebRecorder(),
    player: new WebPlayer(),
    storage: new IndexedDbStorage(),
    localAiRuntime: new WebLocalAiRuntime(),
    speechRecognizer: new WebSpeechRecognizer(),
  }));

  const [isReady, setIsReady] = useState(false);
  const [phrases, setPhrases] = useState<PhraseItem[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [customScenarios, setCustomScenarios] = useState<Scenario[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [tutorTarget, setTutorTarget] = useState<SentenceTutorTarget | null>(null);

  const openSentenceTutor = useCallback(
    (target: SentenceTutorTarget) => {
      adapters.player.stop();
      setTutorTarget(target);
    },
    [adapters]
  );

  const closeSentenceTutor = useCallback(() => {
    setTutorTarget(null);
  }, []);

  const phrasesRef = useRef<PhraseItem[]>(phrases);
  const sessionsRef = useRef<SessionRecord[]>(sessions);
  const customScenariosRef = useRef<Scenario[]>(customScenarios);
  const tombstonesRef = useRef<DeletionTombstones>(createEmptyTombstones());
  const settingsRef = useRef<AppSettings>(settings);

  useEffect(() => {
    phrasesRef.current = phrases;
  }, [phrases]);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    customScenariosRef.current = customScenarios;
  }, [customScenarios]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let active = true;
    const { storage } = adapters;

    Promise.all([
      storage.loadPhrases(),
      storage.loadSessions(),
      storage.loadCustomScenarios(),
      storage.loadSettings(),
      storage.loadTombstones(),
    ])
      .then(
        ([
          loadedPhrases,
          loadedSessions,
          loadedCustomScenarios,
          loadedSettings,
          loadedTombstones,
        ]) => {
          if (!active) return;
          phrasesRef.current = loadedPhrases;
          sessionsRef.current = loadedSessions;
          customScenariosRef.current = loadedCustomScenarios;
          tombstonesRef.current = loadedTombstones
            ? pruneTombstones(loadedTombstones, Date.now())
            : createEmptyTombstones();
          setPhrases(loadedPhrases);
          setSessions(loadedSessions);
          setCustomScenarios(loadedCustomScenarios);
          if (loadedSettings) {
            const merged = { ...DEFAULT_SETTINGS, ...loadedSettings };
            settingsRef.current = merged;
            setSettings(merged);
          }
          setIsReady(true);
        }
      )
      .catch(() => {
        if (!active) return;
        setIsReady(true);
      });

    return () => {
      active = false;
    };
  }, [adapters]);

  const isLiveMode = isProviderConfigured(settings);
  const providerLabel = getProviderBadgeLabel(settings);

  const ttsSynthesizerRef = useRef<AiTtsSynthesizer | null>(null);

  useEffect(() => {
    const config = resolveAiTtsConfig(settings, { geminiBaseUrls: GEMINI_API_BASE_URLS });
    if (!ttsSynthesizerRef.current) {
      ttsSynthesizerRef.current = new AiTtsSynthesizer(config);
    } else {
      ttsSynthesizerRef.current.updateConfig(config);
    }
    if (config) {
      const synth = ttsSynthesizerRef.current;
      adapters.player.setExternalSynthesizer((text, lang, rate) =>
        synth.synthesize(text, lang, rate)
      );
    } else {
      adapters.player.setExternalSynthesizer(null);
    }
    adapters.player.setBrowserTtsPrewarm(settings.ttsAudioPrewarm);
  }, [adapters.player, settings]);

  const persistTombstones = useCallback(
    async (next: DeletionTombstones) => {
      tombstonesRef.current = next;
      await adapters.storage.saveTombstones(next);
    },
    [adapters]
  );

  const getAiClient = useCallback((): AiConversationClient => {
    return createAiClient(settingsRef.current, {
      geminiBaseUrls: GEMINI_API_BASE_URLS,
      localAiRuntime: adapters.localAiRuntime,
    });
  }, [adapters]);

  const addOrUpdatePhrase = useCallback(
    async (phrase: PhraseItem) => {
      const merged = upsertPhrase(phrasesRef.current, phrase);
      phrasesRef.current = merged.phrases;
      setPhrases(merged.phrases);
      await adapters.storage.savePhrase(merged.saved);
      const cleared = clearPhraseTombstone(tombstonesRef.current, {
        id: merged.saved.id,
        english: merged.saved.english,
      });
      if (cleared !== tombstonesRef.current) {
        await persistTombstones(cleared);
      }
      return { saved: merged.saved, isNew: merged.isNew };
    },
    [adapters, persistTombstones]
  );

  const recordPhraseReview = useCallback(
    async (phraseId: string, outcome: boolean | ReviewRating) => {
      const target = phrasesRef.current.find((p) => p.id === phraseId);
      if (!target) return null;
      const updated = recordReviewOutcome(target, outcome);
      const next = phrasesRef.current.map((p) => (p.id === phraseId ? updated : p));
      phrasesRef.current = next;
      setPhrases(next);
      await adapters.storage.updatePhrase(updated);
      return updated;
    },
    [adapters]
  );

  const removePhrase = useCallback(
    async (id: string) => {
      const target = phrasesRef.current.find((p) => p.id === id);
      const next = phrasesRef.current.filter((p) => p.id !== id);
      phrasesRef.current = next;
      setPhrases(next);
      await adapters.storage.deletePhrase(id);
      const nextTombstones = recordPhraseDeletion(
        tombstonesRef.current,
        { id, english: target?.english },
        Date.now()
      );
      await persistTombstones(nextTombstones);
    },
    [adapters, persistTombstones]
  );

  const savePhrasesBatch = useCallback(
    async (updated: PhraseItem[], deleteIds: string[] = []) => {
      if (updated.length === 0 && deleteIds.length === 0) return;
      const deleteSet = new Set(deleteIds);
      const updatedMap = new Map(updated.map((item) => [item.id, item]));
      const next = phrasesRef.current
        .filter((item) => !deleteSet.has(item.id))
        .map((item) => updatedMap.get(item.id) ?? item);

      for (const item of updated) {
        if (!next.some((existing) => existing.id === item.id) && !deleteSet.has(item.id)) {
          next.unshift(item);
        }
      }
      next.sort((a, b) => b.createdAt - a.createdAt);

      phrasesRef.current = next;
      setPhrases(next);
      for (const item of updated) {
        await adapters.storage.savePhrase(item);
      }
      for (const id of deleteIds) {
        await adapters.storage.deletePhrase(id);
      }

      const now = Date.now();
      let nextTombstones = tombstonesRef.current;
      for (const item of updated) {
        nextTombstones = clearPhraseTombstone(nextTombstones, {
          id: item.id,
          english: item.english,
        });
      }
      // Record ID-only tombstones for duplicate-merge deletions so the surviving wording stays alive.
      for (const id of deleteIds) {
        nextTombstones = recordPhraseDeletion(nextTombstones, { id }, now);
      }
      if (nextTombstones !== tombstonesRef.current) {
        await persistTombstones(nextTombstones);
      }
    },
    [adapters, persistTombstones]
  );

  const seedSamplePhrases = useCallback(async () => {
    const samples = createSampleStarterPhrases();
    let next = phrasesRef.current;
    let nextTombstones = tombstonesRef.current;
    for (const item of samples) {
      const merged = upsertPhrase(next, item);
      next = merged.phrases;
      await adapters.storage.savePhrase(merged.saved);
      nextTombstones = clearPhraseTombstone(nextTombstones, {
        id: merged.saved.id,
        english: merged.saved.english,
      });
    }
    phrasesRef.current = next;
    setPhrases(next);
    if (nextTombstones !== tombstonesRef.current) {
      await persistTombstones(nextTombstones);
    }
  }, [adapters, persistTombstones]);

  const saveCompletedSession = useCallback(
    async (session: SessionRecord) => {
      const next = [session, ...sessionsRef.current.filter((s) => s.id !== session.id)];
      sessionsRef.current = next;
      setSessions(next);
      await adapters.storage.saveSession(session);
      const cleared = clearSessionTombstone(tombstonesRef.current, session.id);
      if (cleared !== tombstonesRef.current) {
        await persistTombstones(cleared);
      }
    },
    [adapters, persistTombstones]
  );

  const removeSession = useCallback(
    async (id: string) => {
      const next = sessionsRef.current.filter((s) => s.id !== id);
      sessionsRef.current = next;
      setSessions(next);
      await adapters.storage.deleteSession(id);
      const nextTombstones = recordSessionDeletion(tombstonesRef.current, id, Date.now());
      await persistTombstones(nextTombstones);
    },
    [adapters, persistTombstones]
  );

  const saveCustomScenario = useCallback(
    async (scenario: Scenario) => {
      const next = [scenario, ...customScenariosRef.current.filter((s) => s.id !== scenario.id)];
      customScenariosRef.current = next;
      setCustomScenarios(next);
      await adapters.storage.saveCustomScenario(scenario);
      const cleared = clearCustomScenarioTombstone(tombstonesRef.current, scenario.id);
      if (cleared !== tombstonesRef.current) {
        await persistTombstones(cleared);
      }
    },
    [adapters, persistTombstones]
  );

  const removeCustomScenario = useCallback(
    async (id: string) => {
      const next = customScenariosRef.current.filter((s) => s.id !== id);
      customScenariosRef.current = next;
      setCustomScenarios(next);
      await adapters.storage.deleteCustomScenario(id);
      const nextTombstones = recordCustomScenarioDeletion(tombstonesRef.current, id, Date.now());
      await persistTombstones(nextTombstones);
    },
    [adapters, persistTombstones]
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const mergedSettings: AppSettings = { ...settingsRef.current, ...patch };
      settingsRef.current = mergedSettings;
      setSettings(mergedSettings);
      await adapters.storage.saveSettings(mergedSettings);
    },
    [adapters]
  );

  const exportBackupJson = useCallback(() => {
    return serializeBackup({
      phrases: phrasesRef.current,
      sessions: sessionsRef.current,
      customScenarios: customScenariosRef.current,
      tombstones: tombstonesRef.current,
      settings: settingsRef.current,
    });
  }, []);

  const restoreBackupData = useCallback(
    async (backup: BackupImportItem, options?: { applyPreferences?: boolean }) => {
      const snapshot = prepareRestoreSnapshot(backup.data, Date.now());

      const nextPhraseIds = new Set(snapshot.phrases.map((p) => p.id));
      const nextSessionIds = new Set(snapshot.sessions.map((s) => s.id));
      const nextScenarioIds = new Set(snapshot.customScenarios.map((sc) => sc.id));

      for (const old of phrasesRef.current) {
        if (!nextPhraseIds.has(old.id)) {
          await adapters.storage.deletePhrase(old.id);
        }
      }
      for (const old of sessionsRef.current) {
        if (!nextSessionIds.has(old.id)) {
          await adapters.storage.deleteSession(old.id);
        }
      }
      for (const old of customScenariosRef.current) {
        if (!nextScenarioIds.has(old.id)) {
          await adapters.storage.deleteCustomScenario(old.id);
        }
      }

      for (const item of snapshot.phrases) {
        await adapters.storage.savePhrase(item);
      }
      for (const session of snapshot.sessions) {
        await adapters.storage.saveSession(session);
      }
      for (const sc of snapshot.customScenarios) {
        await adapters.storage.saveCustomScenario(sc);
      }

      await persistTombstones(snapshot.tombstones);

      let appliedPreferences = false;
      const partialPrefs =
        backup.explicitPreferences ?? pickPartialPreferences(backup.data.preferences);
      if (options?.applyPreferences === true && Object.keys(partialPrefs).length > 0) {
        const mergedSettings: AppSettings = {
          ...settingsRef.current,
          ...partialPrefs,
          geminiApiKey: settingsRef.current.geminiApiKey,
          openaiApiKey: settingsRef.current.openaiApiKey,
          customApiKey: settingsRef.current.customApiKey,
          claudeApiKey: settingsRef.current.claudeApiKey,
          googleDriveClientId: settingsRef.current.googleDriveClientId,
          lastDriveSyncAt: settingsRef.current.lastDriveSyncAt,
        };
        await adapters.storage.saveSettings(mergedSettings);
        settingsRef.current = mergedSettings;
        setSettings(mergedSettings);
        appliedPreferences = true;
      }

      phrasesRef.current = snapshot.phrases;
      sessionsRef.current = snapshot.sessions;
      customScenariosRef.current = snapshot.customScenarios;
      setPhrases(snapshot.phrases);
      setSessions(snapshot.sessions);
      setCustomScenarios(snapshot.customScenarios);

      return {
        phrasesCount: snapshot.phrases.length,
        sessionsCount: snapshot.sessions.length,
        customScenariosCount: snapshot.customScenarios.length,
        appliedPreferences,
      };
    },
    [adapters, persistTombstones]
  );

  const importBackupData = useCallback(
    async (
      backups: BackupImportItem | BackupImportItem[],
      options?: { applyPreferences?: boolean }
    ) => {
      const list = Array.isArray(backups) ? backups : [backups];
      const result = mergeBackupBatch(
        {
          phrases: phrasesRef.current,
          sessions: sessionsRef.current,
          customScenarios: customScenariosRef.current,
          tombstones: tombstonesRef.current,
        },
        list
      );

      const survivingPhraseIds = new Set(result.phrases.map((p) => p.id));
      const survivingSessionIds = new Set(result.sessions.map((s) => s.id));
      const survivingScenarioIds = new Set(result.customScenarios.map((sc) => sc.id));

      for (const old of phrasesRef.current) {
        if (!survivingPhraseIds.has(old.id)) {
          await adapters.storage.deletePhrase(old.id);
        }
      }
      for (const old of sessionsRef.current) {
        if (!survivingSessionIds.has(old.id)) {
          await adapters.storage.deleteSession(old.id);
        }
      }
      for (const old of customScenariosRef.current) {
        if (!survivingScenarioIds.has(old.id)) {
          await adapters.storage.deleteCustomScenario(old.id);
        }
      }

      for (const item of result.phrases) {
        await adapters.storage.savePhrase(item);
      }
      for (const session of result.sessions) {
        await adapters.storage.saveSession(session);
      }
      for (const sc of result.customScenarios) {
        await adapters.storage.saveCustomScenario(sc);
      }
      await persistTombstones(result.tombstones);

      let appliedPreferences = false;
      if (
        options?.applyPreferences === true &&
        Object.keys(result.mergedPreferencesPatch).length > 0
      ) {
        // Preserve all device-local secrets and sync metadata while applying explicit preferences only.
        const mergedSettings: AppSettings = {
          ...settingsRef.current,
          ...result.mergedPreferencesPatch,
          geminiApiKey: settingsRef.current.geminiApiKey,
          openaiApiKey: settingsRef.current.openaiApiKey,
          customApiKey: settingsRef.current.customApiKey,
          claudeApiKey: settingsRef.current.claudeApiKey,
          googleDriveClientId: settingsRef.current.googleDriveClientId,
          lastDriveSyncAt: settingsRef.current.lastDriveSyncAt,
        };
        await adapters.storage.saveSettings(mergedSettings);
        settingsRef.current = mergedSettings;
        setSettings(mergedSettings);
        appliedPreferences = true;
      }

      phrasesRef.current = result.phrases;
      sessionsRef.current = result.sessions;
      customScenariosRef.current = result.customScenarios;

      setPhrases(result.phrases);
      setSessions(result.sessions);
      setCustomScenarios(result.customScenarios);

      return {
        addedPhrases: result.addedPhrases,
        updatedPhrases: result.updatedPhrases,
        addedSessions: result.addedSessions,
        addedCustomScenarios: result.addedCustomScenarios,
        deletedPhrases: result.deletedPhrases,
        deletedSessions: result.deletedSessions,
        deletedCustomScenarios: result.deletedCustomScenarios,
        appliedPreferences,
        fileCount: result.fileCount,
      };
    },
    [adapters, persistTombstones]
  );

  const syncWithDrive = useCallback(async () => {
    const currentSettings = settingsRef.current;
    const scope = currentSettings.driveSyncScope;
    const accessToken = await requestDriveAccessToken(
      currentSettings.googleDriveClientId,
      getDriveScopeUrl(scope)
    );

    const localPayload = createBackupPayload({
      phrases: phrasesRef.current,
      sessions: sessionsRef.current,
      customScenarios: customScenariosRef.current,
      tombstones: tombstonesRef.current,
      settings: currentSettings,
    });

    const summary = await syncWithGoogleDrive({
      accessToken,
      scope,
      localPayload,
    });

    const mergedScenarios = summary.mergedPayload.customScenarios ?? customScenariosRef.current;
    const survivingPhraseIds = new Set(summary.mergedPayload.phrases.map((p) => p.id));
    const survivingSessionIds = new Set(summary.mergedPayload.sessions.map((s) => s.id));
    const survivingScenarioIds = new Set(mergedScenarios.map((sc) => sc.id));

    for (const old of phrasesRef.current) {
      if (!survivingPhraseIds.has(old.id)) {
        await adapters.storage.deletePhrase(old.id);
      }
    }
    for (const old of sessionsRef.current) {
      if (!survivingSessionIds.has(old.id)) {
        await adapters.storage.deleteSession(old.id);
      }
    }
    for (const old of customScenariosRef.current) {
      if (!survivingScenarioIds.has(old.id)) {
        await adapters.storage.deleteCustomScenario(old.id);
      }
    }

    for (const item of summary.mergedPayload.phrases) {
      await adapters.storage.savePhrase(item);
    }
    for (const session of summary.mergedPayload.sessions) {
      await adapters.storage.saveSession(session);
    }
    for (const sc of mergedScenarios) {
      await adapters.storage.saveCustomScenario(sc);
    }
    await persistTombstones(summary.mergedPayload.tombstones ?? createEmptyTombstones());

    const mergedSettings: AppSettings = {
      ...currentSettings,
      ...summary.mergedPayload.preferences,
      geminiApiKey: currentSettings.geminiApiKey,
      openaiApiKey: currentSettings.openaiApiKey,
      customApiKey: currentSettings.customApiKey,
      claudeApiKey: currentSettings.claudeApiKey,
      googleDriveClientId: currentSettings.googleDriveClientId,
      lastDriveSyncAt: summary.syncedAt,
    };
    await adapters.storage.saveSettings(mergedSettings);

    phrasesRef.current = summary.mergedPayload.phrases;
    sessionsRef.current = summary.mergedPayload.sessions;
    customScenariosRef.current = mergedScenarios;
    settingsRef.current = mergedSettings;
    setPhrases(summary.mergedPayload.phrases);
    setSessions(summary.mergedPayload.sessions);
    setCustomScenarios(mergedScenarios);
    setSettings(mergedSettings);

    return {
      addedPhrases: summary.addedPhrases,
      updatedPhrases: summary.updatedPhrases,
      addedSessions: summary.addedSessions,
      deletedPhrases: summary.deletedPhrases,
      deletedSessions: summary.deletedSessions,
      deletedCustomScenarios: summary.deletedCustomScenarios,
      createdRemote: summary.createdRemote,
      syncedAt: summary.syncedAt,
    };
  }, [adapters, persistTombstones]);

  const overwriteDriveWithLocal = useCallback(async () => {
    const currentSettings = settingsRef.current;
    const scope = currentSettings.driveSyncScope;
    const accessToken = await requestDriveAccessToken(
      currentSettings.googleDriveClientId,
      getDriveScopeUrl(scope)
    );

    const localPayload = createBackupPayload({
      phrases: phrasesRef.current,
      sessions: sessionsRef.current,
      customScenarios: customScenariosRef.current,
      tombstones: tombstonesRef.current,
      settings: currentSettings,
    });

    const summary = await overwriteGoogleDriveWithLocal({
      accessToken,
      scope,
      localPayload,
    });

    const mergedSettings: AppSettings = {
      ...currentSettings,
      lastDriveSyncAt: summary.syncedAt,
    };
    await adapters.storage.saveSettings(mergedSettings);
    settingsRef.current = mergedSettings;
    setSettings(mergedSettings);

    return {
      createdRemote: summary.createdRemote,
      syncedAt: summary.syncedAt,
    };
  }, [adapters]);

  const clearLocalStudyData = useCallback(async () => {
    const oldPhrases = phrasesRef.current;
    const oldSessions = sessionsRef.current;
    const oldScenarios = customScenariosRef.current;
    for (const item of oldPhrases) {
      await adapters.storage.deletePhrase(item.id);
    }
    for (const session of oldSessions) {
      await adapters.storage.deleteSession(session.id);
    }
    for (const sc of oldScenarios) {
      await adapters.storage.deleteCustomScenario(sc.id);
    }
    // Never record tombstones on local factory reset so Google Drive data stays intact.
    await persistTombstones(createEmptyTombstones());
    phrasesRef.current = [];
    sessionsRef.current = [];
    customScenariosRef.current = [];
    setPhrases([]);
    setSessions([]);
    setCustomScenarios([]);
  }, [adapters, persistTombstones]);

  const value = useMemo<AppContextValue>(
    () => ({
      isReady,
      phrases,
      sessions,
      customScenarios,
      settings,
      isLiveMode,
      providerLabel,
      recorder: adapters.recorder,
      player: adapters.player,
      localAiRuntime: adapters.localAiRuntime,
      speechRecognizer: adapters.speechRecognizer,
      getAiClient,
      tutorTarget,
      openSentenceTutor,
      closeSentenceTutor,
      addOrUpdatePhrase,
      recordPhraseReview,
      removePhrase,
      savePhrasesBatch,
      seedSamplePhrases,
      saveCompletedSession,
      removeSession,
      saveCustomScenario,
      removeCustomScenario,
      updateSettings,
      exportBackupJson,
      restoreBackupData,
      importBackupData,
      syncWithDrive,
      overwriteDriveWithLocal,
      clearLocalStudyData,
    }),
    [
      isReady,
      phrases,
      sessions,
      customScenarios,
      settings,
      isLiveMode,
      providerLabel,
      adapters,
      getAiClient,
      tutorTarget,
      openSentenceTutor,
      closeSentenceTutor,
      addOrUpdatePhrase,
      recordPhraseReview,
      removePhrase,
      savePhrasesBatch,
      seedSamplePhrases,
      saveCompletedSession,
      removeSession,
      saveCustomScenario,
      removeCustomScenario,
      updateSettings,
      exportBackupJson,
      restoreBackupData,
      importBackupData,
      syncWithDrive,
      overwriteDriveWithLocal,
      clearLocalStudyData,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
