import { describe, expect, it } from 'vitest';
import {
  calculateRetrievability,
  DAY_MS,
  ensureFsrsCard,
  formatIntervalJa,
  previewFsrsIntervals,
  scheduleFsrsReview,
  suggestRatingFromReviewEval,
} from '../phrasebook/fsrs';
import type { PhraseItem } from '../types';

function makePhrase(overrides: Partial<PhraseItem> = {}): PhraseItem {
  return {
    id: 'p-test',
    english: 'Could I have the check, please?',
    japanese: 'お会計をお願いします。',
    nuanceNote: 'polite request',
    scenarioId: 'cafe-order',
    scenarioTitleJa: 'カフェ',
    source: 'coach',
    createdAt: 1_000_000,
    lastReviewedAt: null,
    nextReviewAt: 1_000_000,
    reviewCount: 0,
    masteryLevel: 0,
    ...overrides,
  };
}

describe('FSRS-4.5 scheduler', () => {
  it('migrates legacy masteryLevel cards without losing progress', () => {
    const legacy = makePhrase({ masteryLevel: 2, reviewCount: 4, lastReviewedAt: 1_000_000 });
    const card = ensureFsrsCard(legacy);
    expect(card.state).toBe('review');
    expect(card.stability).toBe(3);
    expect(card.reps).toBe(4);
  });

  it('maintains strict monotonic intervals across ratings 1 < 2 <= 3 < 4', () => {
    const now = 10_000_000;
    const newCard = makePhrase({ createdAt: now, nextReviewAt: now });
    const i1 = scheduleFsrsReview(newCard, 1, now).intervalMs;
    const i2 = scheduleFsrsReview(newCard, 2, now).intervalMs;
    const i3 = scheduleFsrsReview(newCard, 3, now).intervalMs;
    const i4 = scheduleFsrsReview(newCard, 4, now).intervalMs;

    expect(i1).toBe(10 * 60 * 1000);
    expect(i1).toBeLessThan(i2);
    expect(i2).toBeLessThanOrEqual(i3);
    expect(i3).toBeLessThan(i4);

    // Existing reviewed card after 3 days
    const reviewed = makePhrase({
      createdAt: now - 5 * DAY_MS,
      lastReviewedAt: now - 3 * DAY_MS,
      nextReviewAt: now,
      reviewCount: 1,
      masteryLevel: 1,
      fsrs: scheduleFsrsReview(newCard, 3, now - 3 * DAY_MS).fsrs,
    });
    const r1 = scheduleFsrsReview(reviewed, 1, now).intervalMs;
    const r2 = scheduleFsrsReview(reviewed, 2, now).intervalMs;
    const r3 = scheduleFsrsReview(reviewed, 3, now).intervalMs;
    const r4 = scheduleFsrsReview(reviewed, 4, now).intervalMs;
    expect(r1).toBeLessThan(r2);
    expect(r2).toBeLessThanOrEqual(r3);
    expect(r3).toBeLessThan(r4);
  });

  it('decays retrievability over time along the forgetting curve', () => {
    const now = 10_000_000;
    const fresh = makePhrase();
    expect(calculateRetrievability(fresh, now)).toBe(0);

    const first = scheduleFsrsReview(fresh, 3, now);
    const afterReview = makePhrase({
      lastReviewedAt: now,
      nextReviewAt: first.nextReviewAt,
      reviewCount: 1,
      masteryLevel: first.masteryLevel,
      fsrs: first.fsrs,
    });

    const rNow = calculateRetrievability(afterReview, now);
    const rDay2 = calculateRetrievability(afterReview, now + 2 * DAY_MS);
    const rDay10 = calculateRetrievability(afterReview, now + 10 * DAY_MS);
    expect(rNow).toBeCloseTo(1, 3);
    expect(rDay2).toBeLessThan(rNow);
    expect(rDay10).toBeLessThan(rDay2);
  });

  it('previews Japanese intervals and suggests ratings from AI evaluation', () => {
    const previews = previewFsrsIntervals(makePhrase(), 10_000_000);
    expect(previews[1]).toBe('10分後');
    expect(formatIntervalJa(2 * 60 * 60 * 1000)).toBe('2時間後');
    expect(formatIntervalJa(40 * DAY_MS)).toBe('約1ヶ月後');

    expect(
      suggestRatingFromReviewEval({
        passed: false,
        userTranscript: 'uh',
        feedbackJa: 'retry',
        naturalExample: 'hello',
        pronunciationFeedback: null,
      })
    ).toBe(1);
    expect(
      suggestRatingFromReviewEval({
        passed: true,
        userTranscript: 'check please',
        feedbackJa: 'ok',
        naturalExample: 'check please',
        pronunciationFeedback: { score: 62, clarityLabel: 'needs_work', summaryJa: '', issues: [] },
      })
    ).toBe(2);
    expect(
      suggestRatingFromReviewEval({
        passed: true,
        userTranscript: 'check please',
        feedbackJa: 'great',
        naturalExample: 'check please',
        pronunciationFeedback: { score: 92, clarityLabel: 'excellent', summaryJa: '', issues: [] },
      })
    ).toBe(4);
  });
});
