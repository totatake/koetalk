import { createContext, useContext } from 'react';
import type { BackupImportItem } from '../../core/backup/backup';
import type { AiConversationClient } from '../../core/gemini/client';
import type { SentenceTutorTarget } from '../../core/tutor/sentenceTutor';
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

export type BackupImportOptions = {
  applyPreferences?: boolean;
};

export type BackupImportSummary = {
  addedPhrases: number;
  updatedPhrases: number;
  addedSessions: number;
  addedCustomScenarios: number;
  deletedPhrases: number;
  deletedSessions: number;
  deletedCustomScenarios: number;
  appliedPreferences: boolean;
  fileCount: number;
};

export type BackupRestoreSummary = {
  phrasesCount: number;
  sessionsCount: number;
  customScenariosCount: number;
  appliedPreferences: boolean;
};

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
  tutorTarget: SentenceTutorTarget | null;
  openSentenceTutor: (target: SentenceTutorTarget) => void;
  closeSentenceTutor: () => void;
  addOrUpdatePhrase: (phrase: PhraseItem) => Promise<{ saved: PhraseItem; isNew: boolean }>;
  recordPhraseReview: (
    phraseId: string,
    outcome: boolean | ReviewRating
  ) => Promise<PhraseItem | null>;
  removePhrase: (id: string) => Promise<void>;
  savePhrasesBatch: (updated: PhraseItem[], deleteIds?: string[]) => Promise<void>;
  seedSamplePhrases: () => Promise<void>;
  saveCompletedSession: (session: SessionRecord) => Promise<void>;
  removeSession: (id: string) => Promise<void>;
  saveCustomScenario: (scenario: Scenario) => Promise<void>;
  removeCustomScenario: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  exportBackupJson: () => string;
  restoreBackupData: (
    backup: BackupImportItem,
    options?: BackupImportOptions
  ) => Promise<BackupRestoreSummary>;
  importBackupData: (
    backups: BackupImportItem | BackupImportItem[],
    options?: BackupImportOptions
  ) => Promise<BackupImportSummary>;
  syncWithDrive: () => Promise<{
    addedPhrases: number;
    updatedPhrases: number;
    addedSessions: number;
    deletedPhrases: number;
    deletedSessions: number;
    deletedCustomScenarios: number;
    createdRemote: boolean;
    syncedAt: string;
  }>;
  overwriteDriveWithLocal: () => Promise<{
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
