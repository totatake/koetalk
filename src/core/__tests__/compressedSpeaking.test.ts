import { describe, expect, it } from 'vitest';
import {
  buildCompressedSpeakingSummary,
  COMPRESSED_ROUND_SECONDS,
  COMPRESSED_TOPICS,
  createCompressedSpeakingSessionRecord,
} from '../spontaneity/compressedSpeaking';
import { COMPRESSED_SPEAKING_PREFIX } from '../spontaneity/metrics';

describe('45-30-20s compressed speaking (Phase 7-4)', () => {
  it('defines standard 45/30/20 rounds and 8 everyday topics', () => {
    expect([...COMPRESSED_ROUND_SECONDS]).toEqual([45, 30, 20]);
    expect(COMPRESSED_TOPICS.length).toBe(8);
  });

  it('computes WPM progression delta when transcripts are present', () => {
    const summary = buildCompressedSpeakingSummary('今日やったこと', [
      {
        targetSeconds: 45,
        durationMs: 45000,
        transcript: 'I woke up early and drank coffee and worked for a while today.',
      },
      {
        targetSeconds: 30,
        durationMs: 30000,
        transcript: 'I woke up early drank coffee and finished my morning work.',
      },
      {
        targetSeconds: 20,
        durationMs: 20000,
        transcript: 'I woke up early drank coffee and finished all my work fast today.',
      },
    ]);

    expect(summary.rounds).toHaveLength(3);
    expect(summary.rounds[0].wpm).toBeGreaterThan(0);
    expect(summary.wpmDelta).toBeGreaterThan(0);
    expect(summary.messageJa).toContain('WPM');
  });

  it('summarizes audio-only rounds cleanly and creates a SessionRecord with drill prefix', () => {
    const rounds = [
      { targetSeconds: 45, durationMs: 40000 },
      { targetSeconds: 30, durationMs: 28000 },
      { targetSeconds: 20, durationMs: 19000 },
    ];
    const summary = buildCompressedSpeakingSummary('お気に入りの店', rounds);
    expect(summary.wpmDelta).toBeNull();
    expect(summary.rounds[0].wpm).toBeNull();
    expect(summary.messageJa).toContain('聞き比べて');

    const record = createCompressedSpeakingSessionRecord({
      topicJa: 'お気に入りの店',
      startedAt: 1000,
      endedAt: 95000,
      rounds,
    });
    expect(record.scenarioId.startsWith(COMPRESSED_SPEAKING_PREFIX)).toBe(true);
    expect(record.userTurnCount).toBe(3);
  });
});
