import type {
  AppSettings,
  DeletionTombstones,
  PhraseItem,
  Scenario,
  SessionRecord,
} from '../core/types';

export interface Storage {
  savePhrase(phrase: PhraseItem): Promise<void>;
  loadPhrases(): Promise<PhraseItem[]>;
  updatePhrase(phrase: PhraseItem): Promise<void>;
  deletePhrase(id: string): Promise<void>;
  saveSession(session: SessionRecord): Promise<void>;
  loadSessions(): Promise<SessionRecord[]>;
  deleteSession(id: string): Promise<void>;
  saveCustomScenario(scenario: Scenario): Promise<void>;
  loadCustomScenarios(): Promise<Scenario[]>;
  deleteCustomScenario(id: string): Promise<void>;
  saveSettings(settings: AppSettings): Promise<void>;
  loadSettings(): Promise<AppSettings | null>;
  saveTombstones(tombstones: DeletionTombstones): Promise<void>;
  loadTombstones(): Promise<DeletionTombstones | null>;
}
