import { describe, expect, it } from 'vitest';
import {
  buildAdaptiveContext,
  formatAdaptivePromptHint,
} from '../conversation/adaptiveContext';
import { buildRoleplaySystemInstruction } from '../gemini/prompts';
import { SCENARIOS } from '../scenarios/scenarios';
import type { PhraseItem, SessionRecord } from '../types';

const now = new Date('2026-12-27T12:00:00Z').getTime();

const samplePhrases: PhraseItem[] = [
  {
    id: 'p-1',
    english: 'Could I switch to oat milk?',
    japanese: 'オーツミルクに変更できますか？',
    nuanceNote: 'switch to',
    scenarioId: 'cafe-order',
    scenarioTitleJa: 'カフェ',
    source: 'coach',
    createdAt: now - 10 * 86400_000,
    lastReviewedAt: now - 8 * 86400_000,
    nextReviewAt: now - 2 * 86400_000,
    reviewCount: 1,
    masteryLevel: 1,
    fsrs: {
      stability: 2,
      difficulty: 6,
      elapsedDays: 8,
      scheduledDays: 2,
      reps: 1,
      lapses: 0,
      state: 'review',
    },
  },
  {
    id: 'p-2',
    english: 'To go, please.',
    japanese: 'テイクアウトでお願いします。',
    nuanceNote: 'to go',
    scenarioId: 'cafe-order',
    scenarioTitleJa: 'カフェ',
    source: 'coach',
    createdAt: now - 2 * 86400_000,
    lastReviewedAt: now - 1 * 86400_000,
    nextReviewAt: now + 5 * 86400_000,
    reviewCount: 2,
    masteryLevel: 2,
  },
];

const sampleSessions: SessionRecord[] = [
  {
    id: 's-1',
    scenarioId: 'cafe-order',
    scenarioTitleJa: 'カフェ',
    category: 'daily',
    level: 'beginner',
    startedAt: now - 86400_000,
    endedAt: now - 86400_000 + 180_000,
    userTurnCount: 2,
    coachHelpCount: 0,
    savedPhraseCount: 1,
    messages: [
      {
        id: 'u-1',
        sender: 'user',
        text: 'Thank you for that latte',
        timestamp: now - 86400_000,
        mode: 'roleplay',
        pronunciationFeedback: {
          score: 72,
          clarityLabel: 'good',
          summaryJa: 'TH と L を確認しましょう。',
          issues: [
            {
              word: 'Thank',
              heardAs: 'サンク',
              tipJa: '舌を歯と歯の間に軽く挟みます。',
            },
            {
              word: 'latte',
              heardAs: 'ラテ',
              tipJa: '舌先を上の歯の裏につけます。',
            },
          ],
        },
      },
    ],
  },
];

describe('Adaptive learner context (Phase 5-4)', () => {
  it('picks lowest-retention phrases and top pronunciation hotspots', () => {
    const ctx = buildAdaptiveContext(samplePhrases, sampleSessions, now);
    expect(ctx.duePhrases).toHaveLength(2);
    expect(ctx.duePhrases[0].english).toBe('Could I switch to oat milk?');
    expect(ctx.pronunciationFocus.length).toBeGreaterThanOrEqual(1);

    const hint = formatAdaptivePromptHint(ctx);
    expect(hint).toContain('Could I switch to oat milk?');
    expect(hint).toContain('Personalization');
    expect(hint).toContain('pronunciation focus');
  });

  it('returns empty hint when no learner history exists and omits it from system prompt', () => {
    const emptyCtx = buildAdaptiveContext([], [], now);
    expect(formatAdaptivePromptHint(emptyCtx)).toBe('');

    const withoutHint = buildRoleplaySystemInstruction(SCENARIOS[0], 'roleplay');
    expect(withoutHint).not.toContain('Personalization');

    const ctx = buildAdaptiveContext(samplePhrases, sampleSessions, now);
    const withHint = buildRoleplaySystemInstruction(SCENARIOS[0], 'roleplay', undefined, ctx);
    expect(withHint).toContain('Could I switch to oat milk?');
  });
});
