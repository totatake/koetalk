export type VadPhase =
  | 'waiting_speech'
  | 'speaking'
  | 'trailing_silence'
  | 'trigger_send'
  | 'timeout_silent';

export type VadConfig = {
  speechThreshold: number;
  silenceDurationMs: number;
  minSpeechMs: number;
  maxWaitForSpeechMs: number;
  maxUtteranceMs: number;
};

export const DEFAULT_VAD_CONFIG: VadConfig = {
  speechThreshold: 0.11,
  silenceDurationMs: 1500,
  minSpeechMs: 350,
  maxWaitForSpeechMs: 12000,
  maxUtteranceMs: 25000,
};

export type VadState = {
  phase: VadPhase;
  startedAtMs: number;
  speechStartedAtMs: number | null;
  lastVoiceAtMs: number | null;
  accumulatedSpeechMs: number;
  lastStepAtMs: number;
};

export function createInitialVadState(startedAtMs: number): VadState {
  return {
    phase: 'waiting_speech',
    startedAtMs,
    speechStartedAtMs: null,
    lastVoiceAtMs: null,
    accumulatedSpeechMs: 0,
    lastStepAtMs: startedAtMs,
  };
}

export function stepVadState(
  state: VadState,
  level: number,
  nowMs: number,
  config: VadConfig = DEFAULT_VAD_CONFIG
): VadState {
  if (state.phase === 'trigger_send' || state.phase === 'timeout_silent') {
    return state;
  }

  const deltaMs = Math.max(0, nowMs - state.lastStepAtMs);
  const hasVoice = level >= config.speechThreshold;

  if (state.phase === 'waiting_speech') {
    if (hasVoice) {
      return {
        phase: 'speaking',
        startedAtMs: state.startedAtMs,
        speechStartedAtMs: nowMs,
        lastVoiceAtMs: nowMs,
        accumulatedSpeechMs: deltaMs,
        lastStepAtMs: nowMs,
      };
    }
    if (nowMs - state.startedAtMs >= config.maxWaitForSpeechMs) {
      return {
        ...state,
        phase: 'timeout_silent',
        lastStepAtMs: nowMs,
      };
    }
    return {
      ...state,
      lastStepAtMs: nowMs,
    };
  }

  const speechStart = state.speechStartedAtMs ?? nowMs;
  if (nowMs - speechStart >= config.maxUtteranceMs) {
    return {
      ...state,
      phase: 'trigger_send',
      lastStepAtMs: nowMs,
    };
  }

  if (hasVoice) {
    return {
      phase: 'speaking',
      startedAtMs: state.startedAtMs,
      speechStartedAtMs: speechStart,
      lastVoiceAtMs: nowMs,
      accumulatedSpeechMs: state.accumulatedSpeechMs + deltaMs,
      lastStepAtMs: nowMs,
    };
  }

  const lastVoice = state.lastVoiceAtMs ?? nowMs;
  const silenceMs = nowMs - lastVoice;

  // Brief noise spike shorter than minSpeechMs resets back to waiting_speech once quiet.
  if (state.accumulatedSpeechMs < config.minSpeechMs) {
    if (silenceMs >= 450) {
      if (nowMs - state.startedAtMs >= config.maxWaitForSpeechMs) {
        return {
          ...state,
          phase: 'timeout_silent',
          lastStepAtMs: nowMs,
        };
      }
      return {
        phase: 'waiting_speech',
        startedAtMs: state.startedAtMs,
        speechStartedAtMs: null,
        lastVoiceAtMs: null,
        accumulatedSpeechMs: 0,
        lastStepAtMs: nowMs,
      };
    }
    return {
      ...state,
      phase: 'speaking',
      lastStepAtMs: nowMs,
    };
  }

  if (silenceMs >= config.silenceDurationMs) {
    return {
      ...state,
      phase: 'trigger_send',
      lastStepAtMs: nowMs,
    };
  }

  return {
    ...state,
    phase: 'trailing_silence',
    lastStepAtMs: nowMs,
  };
}
