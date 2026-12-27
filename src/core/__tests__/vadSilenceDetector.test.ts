import { describe, expect, it } from 'vitest';
import {
  createInitialVadState,
  DEFAULT_VAD_CONFIG,
  stepVadState,
} from '../audio/vadSilenceDetector';

describe('VAD silence detector (Phase 5-5)', () => {
  it('ignores brief noise spikes shorter than minSpeechMs', () => {
    let s = createInitialVadState(0);
    s = stepVadState(s, 0.25, 100);
    expect(s.phase).toBe('speaking');
    s = stepVadState(s, 0.02, 200);
    expect(s.phase).toBe('speaking');
    s = stepVadState(s, 0.02, 700);
    expect(s.phase).toBe('waiting_speech');
  });

  it('continues during brief mid-sentence pauses and triggers send after 1.5s silence', () => {
    let s = createInitialVadState(0);
    s = stepVadState(s, 0.25, 200);
    s = stepVadState(s, 0.3, 450);
    s = stepVadState(s, 0.28, 700);
    expect(s.phase).toBe('speaking');

    // Brief 400ms pause keeps trailing_silence without sending yet.
    s = stepVadState(s, 0.01, 1100);
    expect(s.phase).toBe('trailing_silence');

    // Speech resumes cleanly.
    s = stepVadState(s, 0.22, 1200);
    expect(s.phase).toBe('speaking');

    // Sustained silence >= silenceDurationMs triggers send.
    s = stepVadState(s, 0.01, 1200 + DEFAULT_VAD_CONFIG.silenceDurationMs);
    expect(s.phase).toBe('trigger_send');
  });

  it('times out after maxWaitForSpeechMs with no speech', () => {
    let s = createInitialVadState(1000);
    s = stepVadState(s, 0.02, 6000);
    expect(s.phase).toBe('waiting_speech');
    s = stepVadState(s, 0.02, 1000 + DEFAULT_VAD_CONFIG.maxWaitForSpeechMs);
    expect(s.phase).toBe('timeout_silent');
  });

  it('triggers send once maxUtteranceMs is reached even if speech continues', () => {
    let s = createInitialVadState(0);
    s = stepVadState(s, 0.3, 100);
    s = stepVadState(s, 0.3, 600);
    s = stepVadState(s, 0.3, 100 + DEFAULT_VAD_CONFIG.maxUtteranceMs);
    expect(s.phase).toBe('trigger_send');
  });
});
