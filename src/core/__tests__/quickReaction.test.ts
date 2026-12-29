import { describe, expect, it } from 'vitest';
import { DemoConversationClient } from '../gemini/demoClient';
import { QUICK_REACTION_PREFIX } from '../spontaneity/metrics';
import {
  buildLocalQuickReactionSummary,
  createQuickReactionSessionRecord,
  normalizeQuickReactionSummary,
  pickQuickReactionSet,
  QUICK_REACTION_PROMPTS,
} from '../spontaneity/quickReaction';

describe('English 3s quick reaction drill (Phase 7-4)', () => {
  it('picks 5 unique prompts from a 20-prompt bank', () => {
    expect(QUICK_REACTION_PROMPTS.length).toBeGreaterThanOrEqual(20);
    const picked = pickQuickReactionSet(5, () => 0.25);
    expect(picked).toHaveLength(5);
    expect(new Set(picked.map((p) => p.id)).size).toBe(5);
  });

  it('builds local summary and normalizes AI JSON safely', async () => {
    const attempts = [
      {
        promptId: 'qr-1',
        promptEn: 'Did you have a good weekend?',
        promptJa: '良い週末でしたか？',
        userResponse: 'Yes, it was great!',
        reactionMs: 1800,
        sampleReply: 'Yes, I relaxed at home.',
      },
      {
        promptId: 'qr-2',
        promptEn: 'Sorry, I am running late!',
        promptJa: '遅れそうです！',
        userResponse: '',
        reactionMs: 4200,
        sampleReply: 'No worries!',
      },
    ];

    const local = buildLocalQuickReactionSummary(attempts);
    expect(local.source).toBe('local');
    expect(local.avgReactionMs).toBe(3000);
    expect(local.within3sCount).toBe(1);
    expect(local.items[0].verdict).toBe('fast');
    expect(local.items[1].verdict).toBe('tip');

    const normalized = normalizeQuickReactionSummary(
      {
        summaryJa: '素晴らしいテンポです！',
        items: [{ betterReply: 'Sure, it was relaxing!', commentJa: '自然な返答です。' }],
      },
      attempts,
      'ai'
    );
    expect(normalized.source).toBe('ai');
    expect(normalized.items[0].betterReply).toBe('Sure, it was relaxing!');
    expect(normalized.items[1].betterReply).toBe('No worries!');

    const demo = new DemoConversationClient();
    const demoRes = await demo.evaluateQuickReactions({ attempts });
    expect(demoRes.source).toBe('local');
    expect(demoRes.items).toHaveLength(2);
  });

  it('creates a valid SessionRecord with quick-reaction prefix', () => {
    const rec = createQuickReactionSessionRecord({
      startedAt: 1000,
      endedAt: 50000,
      attempts: [
        {
          promptId: 'qr-1',
          promptEn: 'How are you?',
          promptJa: '元気ですか？',
          userResponse: 'Pretty good!',
          reactionMs: 1200,
          sampleReply: 'Good, thanks!',
        },
      ],
    });
    expect(rec.scenarioId.startsWith(QUICK_REACTION_PREFIX)).toBe(true);
    expect(rec.userTurnCount).toBe(1);
  });
});
