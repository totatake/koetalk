import type {
  ChatMessage,
  CoachAdvice,
  ExtractedPhrase,
  GeminiTurnResponse,
  Scenario,
  SessionRecord,
  SuggestedResponse,
} from '../types';
import type { HistoryEntry } from '../gemini/client';

export type ConversationPhase = 'roleplay' | 'coach' | 'completed';

export type ConversationState = {
  phase: ConversationPhase;
  scenario: Scenario;
  messages: ChatMessage[];
  suggestedResponses: SuggestedResponse[];
  activeCoachAdvice: CoachAdvice | null;
  pendingExtractedPhrase: ExtractedPhrase | null;
  isProcessing: boolean;
  error: string | null;
  userTurnCount: number;
  coachHelpCount: number;
  savedPhraseIds: string[];
  startedAt: number;
};

function makeMessageId(prefix: string, now: number): string {
  return `${prefix}-${now}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createInitialConversationState(
  scenario: Scenario,
  now = Date.now()
): ConversationState {
  const opening: ChatMessage = {
    id: makeMessageId('ai', now),
    sender: 'ai',
    text: scenario.openingMessageEn,
    japaneseTranslation: scenario.openingMessageJa,
    timestamp: now,
    mode: 'roleplay',
  };

  return {
    phase: 'roleplay',
    scenario,
    messages: [opening],
    suggestedResponses: scenario.initialHints.slice(0, 3),
    activeCoachAdvice: null,
    pendingExtractedPhrase: null,
    isProcessing: false,
    error: null,
    userTurnCount: 0,
    coachHelpCount: 0,
    savedPhraseIds: [],
    startedAt: now,
  };
}

export function buildHistoryForAi(messages: ChatMessage[]): HistoryEntry[] {
  return messages.map((msg) => ({
    role: msg.sender === 'user' ? 'user' : 'model',
    text: msg.text,
  }));
}

export function setConversationProcessing(
  state: ConversationState,
  isProcessing: boolean
): ConversationState {
  return {
    ...state,
    isProcessing,
    error: isProcessing ? null : state.error,
  };
}

export function setConversationError(
  state: ConversationState,
  error: string | null
): ConversationState {
  return {
    ...state,
    isProcessing: false,
    error,
  };
}

export type ApplyTurnOptions = {
  savedPhraseId?: string;
  inputKind?: 'audio' | 'text';
  recordedAudio?: { base64: string; mimeType: string };
  now?: number;
};

export function applyTurnResponse(
  state: ConversationState,
  response: GeminiTurnResponse,
  options: ApplyTurnOptions = {}
): ConversationState {
  const { savedPhraseId, inputKind, recordedAudio, now = Date.now() } = options;

  const userMessage: ChatMessage = {
    id: makeMessageId('user', now),
    sender: 'user',
    text: response.userTranscript.trim() || '（音声入力）',
    timestamp: now,
    mode: state.phase === 'coach' ? 'coach' : 'roleplay',
    inputKind,
    detectedLanguage: response.detectedLanguage,
    grammarFeedback: response.grammarFeedback ?? undefined,
    pronunciationFeedback: response.pronunciationFeedback ?? undefined,
    recordedAudio,
  };

  const enteringCoach = response.mode === 'coach';

  const assistantMessage: ChatMessage = {
    id: makeMessageId(enteringCoach ? 'coach' : 'ai', now + 1),
    sender: enteringCoach ? 'coach' : 'ai',
    text: response.aiMessage,
    japaneseTranslation: response.japaneseTranslation || undefined,
    timestamp: now + 1,
    mode: enteringCoach ? 'coach' : 'roleplay',
    coachAdvice: enteringCoach ? response.coachAdvice ?? undefined : undefined,
    savedPhraseId,
  };

  const savedPhraseIds =
    savedPhraseId && !state.savedPhraseIds.includes(savedPhraseId)
      ? [...state.savedPhraseIds, savedPhraseId]
      : state.savedPhraseIds;

  return {
    ...state,
    phase: enteringCoach ? 'coach' : 'roleplay',
    messages: [...state.messages, userMessage, assistantMessage],
    suggestedResponses:
      response.suggestedResponses.length > 0
        ? response.suggestedResponses.slice(0, 3)
        : state.suggestedResponses,
    activeCoachAdvice: enteringCoach ? response.coachAdvice ?? state.activeCoachAdvice : null,
    pendingExtractedPhrase: enteringCoach
      ? response.extractedPhrase ?? state.pendingExtractedPhrase
      : null,
    isProcessing: false,
    error: null,
    userTurnCount: state.userTurnCount + 1,
    coachHelpCount: state.coachHelpCount + (enteringCoach ? 1 : 0),
    savedPhraseIds,
  };
}

export function markConversationCompleted(state: ConversationState): ConversationState {
  return {
    ...state,
    phase: 'completed',
    isProcessing: false,
    error: null,
  };
}

export function toSessionRecord(
  state: ConversationState,
  endedAt = Date.now()
): SessionRecord {
  // Strip raw audio blobs before persisting to IndexedDB / backups to keep local storage light.
  const persistedMessages: ChatMessage[] = state.messages.map((msg) => {
    if (!msg.recordedAudio) return msg;
    const { recordedAudio: _omitAudio, ...rest } = msg;
    void _omitAudio;
    return rest;
  });

  return {
    id: `session-${state.startedAt}-${Math.random().toString(36).slice(2, 7)}`,
    scenarioId: state.scenario.id,
    scenarioTitleJa: state.scenario.titleJa,
    category: state.scenario.category,
    level: state.scenario.level,
    startedAt: state.startedAt,
    endedAt,
    messages: persistedMessages,
    userTurnCount: state.userTurnCount,
    coachHelpCount: state.coachHelpCount,
    savedPhraseCount: state.savedPhraseIds.length,
  };
}
