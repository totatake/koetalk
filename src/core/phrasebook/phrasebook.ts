import type { ExtractedPhrase, PhraseItem, Scenario } from '../types';

const TEN_MINUTES_MS = 10 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const REVIEW_INTERVALS_MS: Record<1 | 2 | 3, number> = {
  1: ONE_DAY_MS,
  2: 3 * ONE_DAY_MS,
  3: 7 * ONE_DAY_MS,
};

function normalizePhraseKey(english: string): string {
  return english.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function createPhraseFromExtracted(
  extracted: ExtractedPhrase,
  scenario: Scenario,
  source: 'coach' | 'feedback',
  now = Date.now()
): PhraseItem {
  return {
    id: `phrase-${now}-${Math.random().toString(36).slice(2, 8)}`,
    english: extracted.english.trim(),
    japanese: extracted.japanese.trim(),
    simpleAlternative: extracted.simpleAlternative?.trim() || undefined,
    nuanceNote: extracted.nuanceNote.trim(),
    scenarioId: scenario.id,
    scenarioTitleJa: scenario.titleJa,
    source,
    createdAt: now,
    lastReviewedAt: null,
    nextReviewAt: now,
    reviewCount: 0,
    masteryLevel: 0,
  };
}

export function upsertPhrase(
  existing: PhraseItem[],
  incoming: PhraseItem
): { phrases: PhraseItem[]; saved: PhraseItem; isNew: boolean } {
  const incomingKey = normalizePhraseKey(incoming.english);
  const existingIndex = existing.findIndex(
    (item) => normalizePhraseKey(item.english) === incomingKey
  );

  if (existingIndex === -1) {
    return {
      phrases: [incoming, ...existing],
      saved: incoming,
      isNew: true,
    };
  }

  const current = existing[existingIndex];
  const updated: PhraseItem = {
    ...current,
    japanese: incoming.japanese || current.japanese,
    simpleAlternative: incoming.simpleAlternative || current.simpleAlternative,
    nuanceNote: incoming.nuanceNote || current.nuanceNote,
    nextReviewAt: Math.min(current.nextReviewAt, incoming.nextReviewAt),
  };

  const next = [...existing];
  next[existingIndex] = updated;
  return {
    phrases: next,
    saved: updated,
    isNew: false,
  };
}

export function countDuePhrases(phrases: PhraseItem[], now = Date.now()): number {
  return phrases.filter((item) => item.nextReviewAt <= now).length;
}

export function selectQuickReviewQueue(
  phrases: PhraseItem[],
  now = Date.now(),
  limit = 3
): PhraseItem[] {
  if (limit <= 0 || phrases.length === 0) return [];

  const sorted = [...phrases].sort((a, b) => {
    const aDue = a.nextReviewAt <= now ? 0 : 1;
    const bDue = b.nextReviewAt <= now ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;

    if (a.masteryLevel !== b.masteryLevel) {
      return a.masteryLevel - b.masteryLevel;
    }

    const aReviewed = a.lastReviewedAt ?? 0;
    const bReviewed = b.lastReviewedAt ?? 0;
    if (aReviewed !== bReviewed) return aReviewed - bReviewed;

    return a.nextReviewAt - b.nextReviewAt;
  });

  return sorted.slice(0, limit);
}

export function recordReviewOutcome(
  phrase: PhraseItem,
  passed: boolean,
  now = Date.now()
): PhraseItem {
  if (!passed) {
    return {
      ...phrase,
      lastReviewedAt: now,
      nextReviewAt: now + TEN_MINUTES_MS,
      reviewCount: phrase.reviewCount + 1,
      masteryLevel: 0,
    };
  }

  const nextMastery = Math.min(3, phrase.masteryLevel + 1) as 1 | 2 | 3;
  return {
    ...phrase,
    lastReviewedAt: now,
    nextReviewAt: now + REVIEW_INTERVALS_MS[nextMastery],
    reviewCount: phrase.reviewCount + 1,
    masteryLevel: nextMastery,
  };
}
