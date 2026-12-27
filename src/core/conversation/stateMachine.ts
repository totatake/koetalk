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
import {
  getScenarioMissions,
  normalizeCompletedMissionIndices,
} from './sessionSummary';

export type ConversationPhase = 'roleplay' | 'coach' | 'completed';

export type RetryGuide = {
  anchorMessageId: string;
  attemptNumber: number;
  previousAttempt: string;
  targetExample?: string;
  tipJa?: string;
  pronunciationScore?: number;
};

export type PendingTurn = {
  anchorMessageId: string;
  attemptCount: number;
  previousPronunciationScore?: number;
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  nextSuggestedResponses: SuggestedResponse[];
  nextCompletedMissionIndices: number[];
  savedPhraseId?: string;
};

export type ConversationState = {
  phase: ConversationPhase;
  scenario: Scenario;
  missions: string[];
  completedMissionIndices: number[];
  messages: ChatMessage[];
  suggestedResponses: SuggestedResponse[];
  activeCoachAdvice: CoachAdvice | null;
  pendingExtractedPhrase: ExtractedPhrase | null;
  repeatPracticeMode: boolean;
  pendingTurn: PendingTurn | null;
  retryGuide: RetryGuide | null;
  retryCountsByAnchor: Record<string, number>;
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

function countTurns(messages: ChatMessage[]): { userTurnCount: number; coachHelpCount: number } {
  return {
    userTurnCount: messages.filter((msg) => msg.sender === 'user').length,
    coachHelpCount: messages.filter((msg) => msg.sender === 'coach').length,
  };
}

function appendUniqueId(ids: string[], id?: string): string[] {
  if (!id || ids.includes(id)) return ids;
  return [...ids, id];
}

function unionMissionIndices(current: number[], incoming: number[] | undefined, count: number): number[] {
  return normalizeCompletedMissionIndices([...current, ...(incoming ?? [])], count);
}

export type InitialConversationOptions = {
  repeatPracticeMode?: boolean;
};

export function createInitialConversationState(
  scenario: Scenario,
  now = Date.now(),
  options: InitialConversationOptions = {}
): ConversationState {
  const initialHints = scenario.initialHints.slice(0, 3);
  const missions = getScenarioMissions(scenario);
  const opening: ChatMessage = {
    id: makeMessageId('ai', now),
    sender: 'ai',
    text: scenario.openingMessageEn,
    japaneseTranslation: scenario.openingMessageJa,
    timestamp: now,
    mode: 'roleplay',
    suggestedResponsesSnapshot: initialHints,
    completedMissionIndicesSnapshot: [],
  };

  return {
    phase: 'roleplay',
    scenario,
    missions,
    completedMissionIndices: [],
    messages: [opening],
    suggestedResponses: initialHints,
    activeCoachAdvice: null,
    pendingExtractedPhrase: null,
    repeatPracticeMode: options.repeatPracticeMode ?? false,
    pendingTurn: null,
    retryGuide: null,
    retryCountsByAnchor: {},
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
  const nextSuggestedResponses =
    response.suggestedResponses.length > 0
      ? response.suggestedResponses.slice(0, 3)
      : state.suggestedResponses;
  const nextCompletedMissionIndices = unionMissionIndices(
    state.completedMissionIndices,
    response.completedMissionIndices,
    state.missions.length
  );

  const assistantMessage: ChatMessage = {
    id: makeMessageId(enteringCoach ? 'coach' : 'ai', now + 1),
    sender: enteringCoach ? 'coach' : 'ai',
    text: response.aiMessage,
    japaneseTranslation: response.japaneseTranslation || undefined,
    timestamp: now + 1,
    mode: enteringCoach ? 'coach' : 'roleplay',
    coachAdvice: enteringCoach ? response.coachAdvice ?? undefined : undefined,
    savedPhraseId,
    suggestedResponsesSnapshot: nextSuggestedResponses,
    completedMissionIndicesSnapshot: nextCompletedMissionIndices,
  };

  const savedPhraseIds = appendUniqueId(state.savedPhraseIds, savedPhraseId);

  if (enteringCoach) {
    const nextMessages = [...state.messages, userMessage, assistantMessage];
    const counts = countTurns(nextMessages);
    return {
      ...state,
      phase: 'coach',
      completedMissionIndices: nextCompletedMissionIndices,
      messages: nextMessages,
      suggestedResponses: nextSuggestedResponses,
      activeCoachAdvice: response.coachAdvice ?? state.activeCoachAdvice,
      pendingExtractedPhrase: response.extractedPhrase ?? state.pendingExtractedPhrase,
      pendingTurn: null,
      retryGuide: null,
      isProcessing: false,
      error: null,
      userTurnCount: counts.userTurnCount,
      coachHelpCount: counts.coachHelpCount,
      savedPhraseIds,
    };
  }

  if (state.repeatPracticeMode) {
    const anchorMessageId = state.messages[state.messages.length - 1]?.id ?? 'root';
    const isSamePendingAnchor = state.pendingTurn?.anchorMessageId === anchorMessageId;
    const attemptCount = isSamePendingAnchor && state.pendingTurn
      ? state.pendingTurn.attemptCount + 1
      : 1;
    const previousPronunciationScore = isSamePendingAnchor && state.pendingTurn
      ? state.pendingTurn.userMessage.pronunciationFeedback?.score ??
        state.pendingTurn.previousPronunciationScore
      : state.retryGuide?.anchorMessageId === anchorMessageId
        ? state.retryGuide.pronunciationScore
        : undefined;

    return {
      ...state,
      pendingTurn: {
        anchorMessageId,
        attemptCount,
        previousPronunciationScore,
        userMessage,
        assistantMessage,
        nextSuggestedResponses,
        nextCompletedMissionIndices,
        savedPhraseId,
      },
      retryGuide: null,
      isProcessing: false,
      error: null,
      savedPhraseIds,
    };
  }

  const nextMessages = [...state.messages, userMessage, assistantMessage];
  const counts = countTurns(nextMessages);
  return {
    ...state,
    phase: 'roleplay',
    completedMissionIndices: nextCompletedMissionIndices,
    messages: nextMessages,
    suggestedResponses: nextSuggestedResponses,
    activeCoachAdvice: null,
    pendingExtractedPhrase: null,
    pendingTurn: null,
    retryGuide: null,
    isProcessing: false,
    error: null,
    userTurnCount: counts.userTurnCount,
    coachHelpCount: counts.coachHelpCount,
    savedPhraseIds,
  };
}

export function commitPendingTurn(state: ConversationState): ConversationState {
  if (!state.pendingTurn) return state;
  const {
    userMessage,
    assistantMessage,
    nextSuggestedResponses,
    nextCompletedMissionIndices,
    savedPhraseId,
  } = state.pendingTurn;
  const nextMessages = [...state.messages, userMessage, assistantMessage];
  const counts = countTurns(nextMessages);

  return {
    ...state,
    phase: 'roleplay',
    completedMissionIndices: unionMissionIndices(
      state.completedMissionIndices,
      nextCompletedMissionIndices,
      state.missions.length
    ),
    messages: nextMessages,
    suggestedResponses: nextSuggestedResponses,
    activeCoachAdvice: null,
    pendingExtractedPhrase: null,
    pendingTurn: null,
    retryGuide: null,
    isProcessing: false,
    error: null,
    userTurnCount: counts.userTurnCount,
    coachHelpCount: counts.coachHelpCount,
    savedPhraseIds: appendUniqueId(state.savedPhraseIds, savedPhraseId),
  };
}

export function discardPendingTurn(state: ConversationState): ConversationState {
  if (!state.pendingTurn) return state;
  return {
    ...state,
    pendingTurn: null,
  };
}

export function setRepeatPracticeMode(
  state: ConversationState,
  enabled: boolean
): ConversationState {
  if (enabled === state.repeatPracticeMode) return state;
  if (!enabled && state.pendingTurn) {
    return {
      ...commitPendingTurn(state),
      repeatPracticeMode: false,
    };
  }
  return {
    ...state,
    repeatPracticeMode: enabled,
  };
}

export function rewindToUserMessage(
  state: ConversationState,
  userMessageId: string
): ConversationState {
  const idx = state.messages.findIndex(
    (msg) => msg.id === userMessageId && msg.sender === 'user'
  );
  if (idx < 1) return state;

  const targetUserMsg = state.messages[idx];
  const followingMsg = state.messages[idx + 1];
  const nextMessages = state.messages.slice(0, idx);
  const anchorMsg = nextMessages[nextMessages.length - 1];
  if (!anchorMsg) return state;

  const isAnchorCoach = anchorMsg.sender === 'coach';
  const suggestedResponses = anchorMsg.suggestedResponsesSnapshot?.length
    ? anchorMsg.suggestedResponsesSnapshot.slice(0, 3)
    : state.scenario.initialHints.slice(0, 3);
  const restoredMissions = normalizeCompletedMissionIndices(
    anchorMsg.completedMissionIndicesSnapshot ?? [],
    state.missions.length
  );

  const attemptNumber = (state.retryCountsByAnchor[anchorMsg.id] ?? 0) + 1;
  const targetExample =
    targetUserMsg.grammarFeedback?.naturalAlternative ||
    targetUserMsg.grammarFeedback?.corrected ||
    (followingMsg?.sender === 'coach' ? followingMsg.coachAdvice?.naturalOption.english : undefined) ||
    (isAnchorCoach ? anchorMsg.coachAdvice?.naturalOption.english : undefined) ||
    undefined;

  const tipJa =
    targetUserMsg.grammarFeedback?.explanationJa ||
    targetUserMsg.pronunciationFeedback?.summaryJa ||
    (followingMsg?.sender === 'coach' ? followingMsg.coachAdvice?.explanation : undefined) ||
    undefined;

  const counts = countTurns(nextMessages);

  return {
    ...state,
    phase: isAnchorCoach ? 'coach' : 'roleplay',
    completedMissionIndices: restoredMissions,
    messages: nextMessages,
    suggestedResponses,
    activeCoachAdvice: isAnchorCoach ? anchorMsg.coachAdvice ?? null : null,
    pendingExtractedPhrase: null,
    pendingTurn: null,
    isProcessing: false,
    error: null,
    userTurnCount: counts.userTurnCount,
    coachHelpCount: counts.coachHelpCount,
    retryGuide: {
      anchorMessageId: anchorMsg.id,
      attemptNumber,
      previousAttempt: targetUserMsg.text,
      targetExample,
      tipJa,
      pronunciationScore: targetUserMsg.pronunciationFeedback?.score,
    },
    retryCountsByAnchor: {
      ...state.retryCountsByAnchor,
      [anchorMsg.id]: attemptNumber,
    },
  };
}

export function rewindLastUserTurn(state: ConversationState): ConversationState {
  for (let i = state.messages.length - 1; i >= 0; i -= 1) {
    if (state.messages[i].sender === 'user') {
      return rewindToUserMessage(state, state.messages[i].id);
    }
  }
  return state;
}

export function dismissRetryGuide(state: ConversationState): ConversationState {
  return {
    ...state,
    retryGuide: null,
  };
}

export function markConversationCompleted(state: ConversationState): ConversationState {
  const base = state.pendingTurn ? commitPendingTurn(state) : state;
  return {
    ...base,
    phase: 'completed',
    isProcessing: false,
    error: null,
    retryGuide: null,
  };
}

export function toSessionRecord(
  state: ConversationState,
  endedAt = Date.now()
): SessionRecord {
  // Strip raw audio blobs and transient UI snapshots before persisting to keep local storage light.
  const persistedMessages: ChatMessage[] = state.messages.map((msg) => {
    if (
      !msg.recordedAudio &&
      !msg.suggestedResponsesSnapshot &&
      !msg.completedMissionIndicesSnapshot
    ) {
      return msg;
    }
    const {
      recordedAudio: _omitAudio,
      suggestedResponsesSnapshot: _omitSnapshot,
      completedMissionIndicesSnapshot: _omitMissions,
      ...rest
    } = msg;
    void _omitAudio;
    void _omitSnapshot;
    void _omitMissions;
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
