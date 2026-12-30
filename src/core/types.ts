export type ScenarioCategory = 'daily' | 'travel' | 'business' | 'freetalk';

export type DifficultyLevel = 'beginner' | 'intermediate' | 'advanced';

export type WarmupPhrase = {
  id: string;
  english: string;
  japanese: string;
  tipJa: string;
};

export type SuggestedResponse = {
  english: string;
  japanese: string;
};

export type Scenario = {
  id: string;
  titleJa: string;
  titleEn: string;
  category: ScenarioCategory;
  level: DifficultyLevel;
  estimatedMinutes: number;
  descriptionJa: string;
  aiRole: string;
  aiPersonaPrompt: string;
  openingMessageEn: string;
  openingMessageJa: string;
  initialHints: SuggestedResponse[];
  warmupPhrases: WarmupPhrase[];
  isCustom?: boolean;
  createdAt?: number;
  missions?: string[];
  contentUpdatedAt?: number;
  createdByModel?: string;
  polishedAt?: number;
  polishedByModel?: string;
  restoredAt?: number;
};

export type CoachOption = {
  english: string;
  japaneseNote: string;
};

export type CoachAdvice = {
  simpleOption: CoachOption;
  naturalOption: CoachOption;
  explanation: string;
  repeatPrompt: string;
};

export type GrammarFeedback = {
  original: string;
  corrected: string;
  naturalAlternative: string;
  explanationJa: string;
  isGreat: boolean;
};

export type PronunciationIssue = {
  word: string;
  heardAs: string;
  tipJa: string;
};

export type PronunciationFeedback = {
  score: number;
  clarityLabel: 'excellent' | 'good' | 'needs_work';
  summaryJa: string;
  issues: PronunciationIssue[];
};

export type PronunciationEvalResponse = {
  userTranscript: string;
  pronunciationFeedback: PronunciationFeedback;
};

export type PhraseReviewKind = 'translate' | 'reaction';

export type ExtractedPhrase = {
  english: string;
  japanese: string;
  simpleAlternative?: string;
  nuanceNote: string;
  reviewKind?: PhraseReviewKind;
  promptEn?: string;
};

export type ConversationMode = 'roleplay' | 'coach';

export type GeminiTurnResponse = {
  mode: ConversationMode;
  detectedLanguage: 'en' | 'ja' | 'mixed';
  userTranscript: string;
  aiMessage: string;
  japaneseTranslation: string;
  suggestedResponses: SuggestedResponse[];
  coachAdvice: CoachAdvice | null;
  grammarFeedback: GrammarFeedback | null;
  pronunciationFeedback: PronunciationFeedback | null;
  extractedPhrase: ExtractedPhrase | null;
  coachRepeatPassed: boolean;
  completedMissionIndices?: number[];
};

export type ReviewEvalResponse = {
  passed: boolean;
  userTranscript: string;
  feedbackJa: string;
  naturalExample: string;
  pronunciationFeedback: PronunciationFeedback | null;
};

export type TurnInput =
  | { type: 'audio'; base64: string; mimeType: string; durationMs: number; transcript?: string }
  | { type: 'text'; text: string };

export type ChatMessage = {
  id: string;
  sender: 'ai' | 'user' | 'coach';
  text: string;
  japaneseTranslation?: string;
  timestamp: number;
  mode: ConversationMode;
  inputKind?: 'audio' | 'text';
  detectedLanguage?: 'en' | 'ja' | 'mixed';
  grammarFeedback?: GrammarFeedback;
  pronunciationFeedback?: PronunciationFeedback;
  coachAdvice?: CoachAdvice;
  savedPhraseId?: string;
  recordedAudio?: { base64: string; mimeType: string };
  suggestedResponsesSnapshot?: SuggestedResponse[];
  completedMissionIndicesSnapshot?: number[];
};

export type ReviewRating = 1 | 2 | 3 | 4;

export type FsrsState = 'new' | 'learning' | 'review' | 'relearning';

export type FsrsCardData = {
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: FsrsState;
};

export type PhraseItem = {
  id: string;
  english: string;
  japanese: string;
  simpleAlternative?: string;
  nuanceNote: string;
  scenarioId: string;
  scenarioTitleJa: string;
  source: 'coach' | 'feedback' | 'manual';
  reviewKind?: PhraseReviewKind;
  promptEn?: string;
  createdAt: number;
  lastReviewedAt: number | null;
  nextReviewAt: number;
  reviewCount: number;
  masteryLevel: 0 | 1 | 2 | 3;
  fsrs?: FsrsCardData;
  contentUpdatedAt?: number;
  polishedAt?: number;
  polishedByModel?: string;
  createdByModel?: string;
  restoredAt?: number;
};

export type SessionRecord = {
  id: string;
  scenarioId: string;
  scenarioTitleJa: string;
  category: ScenarioCategory;
  level: DifficultyLevel;
  startedAt: number;
  endedAt: number;
  messages: ChatMessage[];
  userTurnCount: number;
  coachHelpCount: number;
  savedPhraseCount: number;
  restoredAt?: number;
};

export type DeletedPhraseTombstone = {
  id: string;
  englishKey: string;
  deletedAt: number;
};

export type DeletedEntityTombstone = {
  id: string;
  deletedAt: number;
};

export type DeletionTombstones = {
  phrases: DeletedPhraseTombstone[];
  sessions: DeletedEntityTombstone[];
  customScenarios: DeletedEntityTombstone[];
};

export const EMPTY_TOMBSTONES: DeletionTombstones = {
  phrases: [],
  sessions: [],
  customScenarios: [],
};

export type AiProviderId = 'gemini' | 'openai' | 'openai_compatible' | 'claude' | 'local';

export type CustomAudioMode = 'transcribe_then_chat' | 'native_audio';

export type DriveSyncScope = 'appdata' | 'file';

export type TtsEngine = 'browser' | 'ai';

export type AppSettings = {
  aiProvider: AiProviderId;
  geminiApiKey: string;
  geminiModel: string;
  openaiApiKey: string;
  openaiModel: string;
  customBaseUrl: string;
  customApiKey: string;
  customModel: string;
  customAudioMode: CustomAudioMode;
  customSttBaseUrl: string;
  customSttModel: string;
  claudeApiKey: string;
  claudeModel: string;
  googleDriveClientId: string;
  driveSyncScope: DriveSyncScope;
  lastDriveSyncAt: string | null;
  speechRate: number;
  ttsEngine: TtsEngine;
  ttsAudioPrewarm: boolean;
  aiTtsVoice: string;
  customTtsBaseUrl: string;
  customTtsModel: string;
  showSubtitles: boolean;
  showJapaneseTranslation: boolean;
  autoPlayAiVoice: boolean;
  pttInputMode: 'hold' | 'toggle';
  reminderTime: string;
  dailyGoalMinutes: number;
};

export const DEFAULT_SETTINGS: AppSettings = {
  aiProvider: 'gemini',
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  openaiApiKey: '',
  openaiModel: 'gpt-4o-mini',
  customBaseUrl: '',
  customApiKey: '',
  customModel: '',
  customAudioMode: 'transcribe_then_chat',
  customSttBaseUrl: '',
  customSttModel: 'whisper-1',
  claudeApiKey: '',
  claudeModel: 'claude-sonnet-4-20250514',
  googleDriveClientId: '',
  driveSyncScope: 'appdata',
  lastDriveSyncAt: null,
  speechRate: 0.95,
  ttsEngine: 'browser',
  ttsAudioPrewarm: false,
  aiTtsVoice: 'auto',
  customTtsBaseUrl: '',
  customTtsModel: 'tts-1',
  showSubtitles: true,
  showJapaneseTranslation: true,
  autoPlayAiVoice: true,
  pttInputMode: 'hold',
  reminderTime: '21:00',
  dailyGoalMinutes: 5,
};
