import { describe, expect, it } from 'vitest';
import {
  COMPRESSED_SPEAKING_PREFIX,
  computeReactionStats,
  computeWordsPerMinute,
  FILLER_CHIPS,
  formatReactionSeconds,
  isSpecialDrillScenarioId,
  PRONUNCIATION_DRILL_PREFIX,
  QUICK_REACTION_PREFIX,
} from '../spontaneity/metrics';

describe('Spontaneity metrics core (Phase 7-1)', () => {
  it('identifies all special drill scenario IDs accurately', () => {
    expect(isSpecialDrillScenarioId(`${PRONUNCIATION_DRILL_PREFIX}TH の音`)).toBe(true);
    expect(isSpecialDrillScenarioId(`${QUICK_REACTION_PREFIX}5-set`)).toBe(true);
    expect(isSpecialDrillScenarioId(`${COMPRESSED_SPEAKING_PREFIX}45-30-20`)).toBe(true);
    expect(isSpecialDrillScenarioId('cafe-order')).toBe(false);
    expect(FILLER_CHIPS.length).toBe(4);
  });

  it('formats reaction seconds cleanly within bounds', () => {
    expect(formatReactionSeconds(1840)).toBe('1.8秒');
    expect(formatReactionSeconds(20)).toBe('0.1秒');
    expect(formatReactionSeconds(120000)).toBe('99.9秒');
  });

  it('computes reaction stats and filters outliers', () => {
    expect(computeReactionStats([]).avgMs).toBeNull();

    const fast = computeReactionStats([1500, 2500, 90000, -10]);
    expect(fast.count).toBe(2);
    expect(fast.avgMs).toBe(2000);
    expect(fast.within3sCount).toBe(2);
    expect(fast.summaryJa).toContain('反応が速く');

    const mid = computeReactionStats([4000, 5000]);
    expect(mid.summaryJa).toContain('落ち着いた良いペース');

    const slow = computeReactionStats([7000, 8000]);
    expect(slow.summaryJa).toContain('1語目');
  });

  it('computes words per minute from transcript and duration', () => {
    const res = computeWordsPerMinute('I really enjoyed the coffee today!', 30000);
    expect(res.wordCount).toBe(6);
    expect(res.wpm).toBe(12);

    const zero = computeWordsPerMinute('', 0);
    expect(zero.wordCount).toBe(0);
    expect(zero.wpm).toBe(0);
  });
});
