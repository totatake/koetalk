import type { ExtractedPhrase, PhraseItem, ReviewRating, Scenario } from '../types';
import { calculateRetrievability, scheduleFsrsReview } from './fsrs';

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

    const aRet = calculateRetrievability(a, now);
    const bRet = calculateRetrievability(b, now);
    if (Math.abs(aRet - bRet) > 0.0001) {
      return aRet - bRet;
    }

    if (a.masteryLevel !== b.masteryLevel) {
      return a.masteryLevel - b.masteryLevel;
    }

    return a.nextReviewAt - b.nextReviewAt;
  });

  return sorted.slice(0, limit);
}

export function recordReviewOutcome(
  phrase: PhraseItem,
  outcome: boolean | ReviewRating,
  now = Date.now()
): PhraseItem {
  const rating: ReviewRating =
    typeof outcome === 'boolean' ? (outcome ? 3 : 1) : outcome;
  const scheduled = scheduleFsrsReview(phrase, rating, now);

  return {
    ...phrase,
    lastReviewedAt: now,
    nextReviewAt: scheduled.nextReviewAt,
    reviewCount: phrase.reviewCount + 1,
    masteryLevel: scheduled.masteryLevel,
    fsrs: scheduled.fsrs,
  };
}
