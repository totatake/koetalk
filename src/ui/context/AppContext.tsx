import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IndexedDbStorage } from '../../adapters/web/IndexedDbStorage';
import { WebPlayer } from '../../adapters/web/WebPlayer';
import { WebRecorder } from '../../adapters/web/WebRecorder';
import {
  mergeRestoredPhrases,
  mergeRestoredSessions,
  serializeBackup,
  type KoeTalkBackupV1,
} from '../../core/backup/backup';
import {
  DEFAULT_GEMINI_BASE_URL,
  GeminiClient,
  type AiConversationClient,
} from '../../core/gemini/client';
import { DemoConversationClient } from '../../core/gemini/demoClient';
import { recordReviewOutcome, upsertPhrase } from '../../core/phrasebook/phrasebook';
import { createSampleStarterPhrases } from '../../core/scenarios/scenarios';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type PhraseItem,
  type ReviewRating,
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
  }));

  const [isReady, setIsReady] = useState(false);
  const [phrases, setPhrases] = useState<PhraseItem[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const phrasesRef = useRef<PhraseItem[]>(phrases);
  const sessionsRef = useRef<SessionRecord[]>(sessions);
  const settingsRef = useRef<AppSettings>(settings);

  useEffect(() => {
    phrasesRef.current = phrases;
  }, [phrases]);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let active = true;
    const { storage } = adapters;

    Promise.all([storage.loadPhrases(), storage.loadSessions(), storage.loadSettings()])
      .then(([loadedPhrases, loadedSessions, loadedSettings]) => {
        if (!active) return;
        phrasesRef.current = loadedPhrases;
        sessionsRef.current = loadedSessions;
        setPhrases(loadedPhrases);
        setSessions(loadedSessions);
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

  const isLiveMode = settings.geminiApiKey.trim().length > 0;

  const getAiClient = useCallback((): AiConversationClient => {
    const key = settingsRef.current.geminiApiKey.trim();
    if (key.length > 0) {
      return new GeminiClient({
        apiKey: key,
        model: settingsRef.current.geminiModel,
        apiBaseUrls: GEMINI_API_BASE_URLS,
      });
    }
    return new DemoConversationClient();
  }, []);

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
      settings: settingsRef.current,
    });
  }, []);

  const importBackupData = useCallback(
    async (backup: KoeTalkBackupV1) => {
      const phraseResult = mergeRestoredPhrases(phrasesRef.current, backup.phrases);
      const sessionResult = mergeRestoredSessions(sessionsRef.current, backup.sessions);

      for (const item of phraseResult.merged) {
        await adapters.storage.savePhrase(item);
      }
      for (const session of sessionResult.merged) {
        await adapters.storage.saveSession(session);
      }

      // Preserve the current device's geminiApiKey while restoring non-secret preferences.
      const mergedSettings: AppSettings = {
        ...settingsRef.current,
        ...backup.preferences,
        geminiApiKey: settingsRef.current.geminiApiKey,
      };
      await adapters.storage.saveSettings(mergedSettings);

      phrasesRef.current = phraseResult.merged;
      sessionsRef.current = sessionResult.merged;
      settingsRef.current = mergedSettings;

      setPhrases(phraseResult.merged);
      setSessions(sessionResult.merged);
      setSettings(mergedSettings);

      return {
        addedPhrases: phraseResult.addedCount,
        addedSessions: sessionResult.addedCount,
      };
    },
    [adapters]
  );

  const clearLocalStudyData = useCallback(async () => {
    const oldPhrases = phrasesRef.current;
    const oldSessions = sessionsRef.current;
    for (const item of oldPhrases) {
      await adapters.storage.deletePhrase(item.id);
    }
    for (const session of oldSessions) {
      await adapters.storage.deleteSession(session.id);
    }
    phrasesRef.current = [];
    sessionsRef.current = [];
    setPhrases([]);
    setSessions([]);
  }, [adapters]);

  const value = useMemo<AppContextValue>(
    () => ({
      isReady,
      phrases,
      sessions,
      settings,
      isLiveMode,
      recorder: adapters.recorder,
      player: adapters.player,
      getAiClient,
      addOrUpdatePhrase,
      recordPhraseReview,
      removePhrase,
      seedSamplePhrases,
      saveCompletedSession,
      removeSession,
      updateSettings,
      exportBackupJson,
      importBackupData,
      clearLocalStudyData,
    }),
    [
      isReady,
      phrases,
      sessions,
      settings,
      isLiveMode,
      adapters,
      getAiClient,
      addOrUpdatePhrase,
      recordPhraseReview,
      removePhrase,
      seedSamplePhrases,
      saveCompletedSession,
      removeSession,
      updateSettings,
      exportBackupJson,
      importBackupData,
      clearLocalStudyData,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
