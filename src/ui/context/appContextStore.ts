import { createContext, useContext } from 'react';
import type { KoeTalkBackupV1 } from '../../core/backup/backup';
import type { AiConversationClient } from '../../core/gemini/client';
import type {
  AppSettings,
  PhraseItem,
  ReviewRating,
  Scenario,
  SessionRecord,
} from '../../core/types';
import type { AudioPlayer } from '../../ports/AudioPlayer';
import type { AudioRecorder } from '../../ports/AudioRecorder';
import type { LocalAiRuntime } from '../../ports/LocalAi';
import type { SpeechRecognizer } from '../../ports/SpeechRecognizer';

export type AppContextValue = {
  isReady: boolean;
  phrases: PhraseItem[];
  sessions: SessionRecord[];
  customScenarios: Scenario[];
  settings: AppSettings;
  isLiveMode: boolean;
  providerLabel: string;
  recorder: AudioRecorder;
  player: AudioPlayer;
  localAiRuntime: LocalAiRuntime;
  speechRecognizer: SpeechRecognizer;
  getAiClient: () => AiConversationClient;
  addOrUpdatePhrase: (phrase: PhraseItem) => Promise<{ saved: PhraseItem; isNew: boolean }>;
  recordPhraseReview: (
    phraseId: string,
    outcome: boolean | ReviewRating
  ) => Promise<PhraseItem | null>;
  removePhrase: (id: string) => Promise<void>;
  seedSamplePhrases: () => Promise<void>;
  saveCompletedSession: (session: SessionRecord) => Promise<void>;
  removeSession: (id: string) => Promise<void>;
  saveCustomScenario: (scenario: Scenario) => Promise<void>;
  removeCustomScenario: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  exportBackupJson: () => string;
  importBackupData: (
    backup: KoeTalkBackupV1
  ) => Promise<{ addedPhrases: number; addedSessions: number }>;
  syncWithDrive: () => Promise<{
    addedPhrases: number;
    updatedPhrases: number;
    addedSessions: number;
    createdRemote: boolean;
    syncedAt: string;
  }>;
  clearLocalStudyData: () => Promise<void>;
};

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
