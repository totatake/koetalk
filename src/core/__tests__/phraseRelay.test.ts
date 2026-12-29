import { describe, expect, it } from 'vitest';
import { selectRelayQueue, STARTER_RELAY_PHRASES } from '../spontaneity/phraseRelay';
import type { PhraseItem } from '../types';

function makePhrase(id: string, nextReviewAt: number): PhraseItem {
  return {
    id,
    english: `Phrase ${id}`,
    japanese: `フレーズ ${id}`,
    nuanceNote: '',
    scenarioId: 'cafe-order',
    scenarioTitleJa: 'カフェ',
    source: 'coach',
    createdAt: 1000,
    lastReviewedAt: null,
    nextReviewAt,
    reviewCount: 0,
    masteryLevel: 0,
  };
}

describe('Phrasebook quick-response relay (Phase 7-3)', () => {
  it('provides 5 practical starter phrases', () => {
    expect(STARTER_RELAY_PHRASES).toHaveLength(5);
    for (const item of STARTER_RELAY_PHRASES) {
      expect(item.english.trim().length).toBeGreaterThan(0);
      expect(item.japanese.trim().length).toBeGreaterThan(0);
    }
  });

  it('selects due phrases first and caps queue at limit', () => {
    const now = 50_000;
    const phrases = [
      makePhrase('future-1', now + 100_000),
      makePhrase('due-1', now - 5_000),
      makePhrase('future-2', now + 200_000),
      makePhrase('due-2', now - 1_000),
    ];

    const queue = selectRelayQueue(phrases, now, 3);
    expect(queue).toHaveLength(3);
    expect(queue[0].id.startsWith('due-')).toBe(true);
    expect(queue[1].id.startsWith('due-')).toBe(true);
  });

  it('propagates reviewKind and promptEn for reaction cards including legacy items', () => {
    const now = 50_000;
    const reaction: PhraseItem = {
      ...makePhrase('qr-1', now - 2_000),
      scenarioId: 'quick-reaction',
      promptEn: 'Do you need a bag for that?',
    };
    const normal = makePhrase('n-1', now - 1_000);

    const queue = selectRelayQueue([reaction, normal], now, 2);
    expect(queue[0].reviewKind).toBe('reaction');
    expect(queue[0].promptEn).toBe('Do you need a bag for that?');
    expect(queue[1].reviewKind).toBe('translate');
  });
});
