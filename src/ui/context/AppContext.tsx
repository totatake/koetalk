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
  serializeBackup,
  type BackupImportItem,
} from '../../core/backup/backup';
import {
  DEFAULT_GEMINI_BASE_URL,
  type AiConversationClient,
} from '../../core/gemini/client';
import { getDriveScopeUrl, syncWithGoogleDrive } from '../../core/sync/driveSync';
import type { SentenceTutorTarget } from '../../core/tutor/sentenceTutor';
import { recordReviewOutcome, upsertPhrase } from '../../core/phrasebook/phrasebook';
import { createSampleStarterPhrases } from '../../core/scenarios/scenarios';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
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
    ])
      .then(([loadedPhrases, loadedSessions, loadedCustomScenarios, loadedSettings]) => {
        if (!active) return;
        phrasesRef.current = loadedPhrases;
        sessionsRef.current = loadedSessions;
        customScenariosRef.current = loadedCustomScenarios;
        setPhrases(loadedPhrases);
        setSessions(loadedSessions);
        setCustomScenarios(loadedCustomScenarios);
        if (loadedSettings) {
          const merged = { ...DEFAULT_SETTINGS, ...loadedSettings };
          settingsRef.current = merged;
          setSettings(merged);
        }
        setIsReady(true);
      })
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
      return { saved: merged.saved, isNew: merged.isNew };
    },
    [adapters]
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
      const next = phrasesRef.current.filter((p) => p.id !== id);
      phrasesRef.current = next;
      setPhrases(next);
      await adapters.storage.deletePhrase(id);
    },
    [adapters]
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
    },
    [adapters]
  );

  const seedSamplePhrases = useCallback(async () => {
    const samples = createSampleStarterPhrases();
    let next = phrasesRef.current;
    for (const item of samples) {
      const merged = upsertPhrase(next, item);
      next = merged.phrases;
      await adapters.storage.savePhrase(merged.saved);
    }
    phrasesRef.current = next;
    setPhrases(next);
  }, [adapters]);

  const saveCompletedSession = useCallback(
    async (session: SessionRecord) => {
      const next = [session, ...sessionsRef.current.filter((s) => s.id !== session.id)];
      sessionsRef.current = next;
      setSessions(next);
      await adapters.storage.saveSession(session);
    },
    [adapters]
  );

  const removeSession = useCallback(
    async (id: string) => {
      const next = sessionsRef.current.filter((s) => s.id !== id);
      sessionsRef.current = next;
      setSessions(next);
      await adapters.storage.deleteSession(id);
    },
    [adapters]
  );

  const saveCustomScenario = useCallback(
    async (scenario: Scenario) => {
      const next = [scenario, ...customScenariosRef.current.filter((s) => s.id !== scenario.id)];
      customScenariosRef.current = next;
      setCustomScenarios(next);
      await adapters.storage.saveCustomScenario(scenario);
    },
    [adapters]
  );

  const removeCustomScenario = useCallback(
    async (id: string) => {
      const next = customScenariosRef.current.filter((s) => s.id !== id);
      customScenariosRef.current = next;
      setCustomScenarios(next);
      await adapters.storage.deleteCustomScenario(id);
    },
    [adapters]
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
      settings: settingsRef.current,
    });
  }, []);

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
        },
        list
      );

      for (const item of result.phrases) {
        await adapters.storage.savePhrase(item);
      }
      for (const session of result.sessions) {
        await adapters.storage.saveSession(session);
      }
      for (const sc of result.customScenarios) {
        await adapters.storage.saveCustomScenario(sc);
      }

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
        appliedPreferences,
        fileCount: result.fileCount,
      };
    },
    [adapters]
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
      settings: currentSettings,
    });

    const summary = await syncWithGoogleDrive({
      accessToken,
      scope,
      localPayload,
    });

    for (const item of summary.mergedPayload.phrases) {
      await adapters.storage.savePhrase(item);
    }
    for (const session of summary.mergedPayload.sessions) {
      await adapters.storage.saveSession(session);
    }
    const mergedScenarios = summary.mergedPayload.customScenarios ?? customScenariosRef.current;
    for (const sc of mergedScenarios) {
      await adapters.storage.saveCustomScenario(sc);
    }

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
    phrasesRef.current = [];
    sessionsRef.current = [];
    customScenariosRef.current = [];
    setPhrases([]);
    setSessions([]);
    setCustomScenarios([]);
  }, [adapters]);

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
      importBackupData,
      syncWithDrive,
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
      importBackupData,
      syncWithDrive,
      clearLocalStudyData,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
