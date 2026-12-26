import { describe, expect, it } from 'vitest';
import {
  countDuePhrases,
  createPhraseFromExtracted,
  recordReviewOutcome,
  selectQuickReviewQueue,
  upsertPhrase,
} from '../phrasebook/phrasebook';
import { SCENARIOS } from '../scenarios/scenarios';
import type { PhraseItem } from '../types';

const cafe = SCENARIOS[0];

describe('Phrasebook & 3-minute review queue', () => {
  it('deduplicates phrases case-insensitively and preserves earlier review history', () => {
    const first = createPhraseFromExtracted(
      {
        english: 'Could I switch to oat milk?',
        japanese: 'オーツミルクに変更できますか？',
        nuanceNote: 'tip 1',
      },
      cafe,
      'coach',
      1000
    );
    const second = createPhraseFromExtracted(
      {
        english: '  could i switch to   oat milk? ',
        japanese: 'オーツミルクに変えられますか？',
        simpleAlternative: 'Oat milk, please.',
        nuanceNote: 'tip 2',
      },
      cafe,
      'coach',
      2000
    );

    const added = upsertPhrase([], first);
    expect(added.isNew).toBe(true);
    expect(added.phrases).toHaveLength(1);

    const merged = upsertPhrase(added.phrases, second);
    expect(merged.isNew).toBe(false);
    expect(merged.phrases).toHaveLength(1);
    expect(merged.saved.id).toBe(first.id);
    expect(merged.saved.simpleAlternative).toBe('Oat milk, please.');
  });

  it('caps quick review queue at 3 items prioritizing due and lowest mastery', () => {
    const now = 10_000_000;
    const make = (id: string, mastery: 0 | 1 | 2 | 3, nextReviewAt: number): PhraseItem => ({
      id,
      english: `Phrase ${id}`,
      japanese: `表現 ${id}`,
      nuanceNote: 'note',
      scenarioId: cafe.id,
      scenarioTitleJa: cafe.titleJa,
      source: 'coach',
      createdAt: now - 1000,
      lastReviewedAt: null,
      nextReviewAt,
      reviewCount: 0,
      masteryLevel: mastery,
    });

    const items = [
      make('future-high', 3, now + 99999),
      make('due-m2', 2, now - 500),
      make('due-m0-b', 0, now - 100),
      make('due-m0-a', 0, now - 900),
      make('due-m1', 1, now - 400),
    ];

    expect(countDuePhrases(items, now)).toBe(4);
    const queue = selectQuickReviewQueue(items, now, 3);
    expect(queue.map((p) => p.id)).toEqual(['due-m0-a', 'due-m0-b', 'due-m1']);
  });

  it('advances mastery interval on pass and resets to 10-min retry on fail', () => {
    const now = 1_000_000;
    const phrase = createPhraseFromExtracted(
      {
        english: 'To go, please.',
        japanese: 'テイクアウトで。',
        nuanceNote: 'short',
      },
      cafe,
      'coach',
      now
    );

    const pass1 = recordReviewOutcome(phrase, true, now);
    expect(pass1.masteryLevel).toBe(1);
    expect(pass1.reviewCount).toBe(1);
    expect(pass1.nextReviewAt).toBe(now + 24 * 60 * 60 * 1000);

    const pass2 = recordReviewOutcome(pass1, true, now);
    expect(pass2.masteryLevel).toBe(2);
    expect(pass2.nextReviewAt).toBe(now + 3 * 24 * 60 * 60 * 1000);

    const pass3 = recordReviewOutcome(pass2, true, now);
    expect(pass3.masteryLevel).toBe(3);
    expect(pass3.nextReviewAt).toBe(now + 7 * 24 * 60 * 60 * 1000);

    const failed = recordReviewOutcome(pass3, false, now);
    expect(failed.masteryLevel).toBe(0);
    expect(failed.nextReviewAt).toBe(now + 10 * 60 * 1000);
  });
});
