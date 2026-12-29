import type {
  ExtractedPhrase,
  PhraseItem,
  PhraseReviewKind,
  ReviewRating,
  Scenario,
} from '../types';
import { calculateRetrievability, scheduleFsrsReview } from './fsrs';

function normalizePhraseKey(english: string): string {
  return english.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getPhraseReviewKind(
  phrase: Pick<PhraseItem, 'reviewKind' | 'scenarioId'>
): PhraseReviewKind {
  if (phrase.reviewKind === 'reaction' || phrase.reviewKind === 'translate') {
    return phrase.reviewKind;
  }
  return phrase.scenarioId === 'quick-reaction' ||
    phrase.scenarioId.startsWith('quick-reaction:')
    ? 'reaction'
    : 'translate';
}

export function isReactionPhrase(
  phrase: Pick<PhraseItem, 'reviewKind' | 'scenarioId'>
): boolean {
  return getPhraseReviewKind(phrase) === 'reaction';
}

export function createPhraseFromExtracted(
  extracted: ExtractedPhrase,
  scenario: Scenario,
  source: 'coach' | 'feedback',
  now = Date.now()
): PhraseItem {
  const promptEn = extracted.promptEn?.trim();
  return {
    id: `phrase-${now}-${Math.random().toString(36).slice(2, 8)}`,
    english: extracted.english.trim(),
    japanese: extracted.japanese.trim(),
    simpleAlternative: extracted.simpleAlternative?.trim() || undefined,
    nuanceNote: extracted.nuanceNote.trim(),
    scenarioId: scenario.id,
    scenarioTitleJa: scenario.titleJa,
    source,
    ...(extracted.reviewKind ? { reviewKind: extracted.reviewKind } : {}),
    ...(promptEn ? { promptEn } : {}),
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
  const reviewKind = incoming.reviewKind ?? current.reviewKind;
  const promptEn = incoming.promptEn || current.promptEn;
  const updated: PhraseItem = {
    ...current,
    japanese: incoming.japanese || current.japanese,
    simpleAlternative: incoming.simpleAlternative || current.simpleAlternative,
    nuanceNote: incoming.nuanceNote || current.nuanceNote,
    ...(reviewKind ? { reviewKind } : {}),
    ...(promptEn ? { promptEn } : {}),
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

export type PhraseContentPatch = {
  english?: string;
  japanese?: string;
  simpleAlternative?: string;
  nuanceNote?: string;
  promptEn?: string;
  polishedAt?: number;
  polishedByModel?: string;
};

function mergeDuplicateReviewState(primaryItem: PhraseItem, otherItem: PhraseItem): {
  createdAt: number;
  lastReviewedAt: number | null;
  nextReviewAt: number;
  reviewCount: number;
  masteryLevel: 0 | 1 | 2 | 3;
  fsrs: PhraseItem['fsrs'];
} {
  const aReviewed = primaryItem.lastReviewedAt ?? -1;
  const bReviewed = otherItem.lastReviewedAt ?? -1;
  const preferOther =
    bReviewed > aReviewed ||
    (bReviewed === aReviewed && otherItem.reviewCount > primaryItem.reviewCount);
  const winner = preferOther ? otherItem : primaryItem;
  const loser = preferOther ? primaryItem : otherItem;

  return {
    createdAt: Math.min(primaryItem.createdAt, otherItem.createdAt),
    lastReviewedAt: winner.lastReviewedAt,
    nextReviewAt: winner.nextReviewAt,
    reviewCount: winner.reviewCount,
    masteryLevel: winner.masteryLevel,
    fsrs: winner.fsrs ?? loser.fsrs,
  };
}

export function applyPhraseContentUpdate(
  existing: PhraseItem[],
  targetId: string,
  patch: PhraseContentPatch,
  now = Date.now()
): { phrases: PhraseItem[]; updated: PhraseItem | null; removedDuplicateId?: string } {
  const targetIndex = existing.findIndex((item) => item.id === targetId);
  if (targetIndex === -1) {
    return { phrases: existing, updated: null };
  }

  const current = existing[targetIndex];
  const nextEnglish =
    typeof patch.english === 'string' && patch.english.trim()
      ? patch.english.trim()
      : current.english;
  const nextJapanese =
    typeof patch.japanese === 'string' && patch.japanese.trim()
      ? patch.japanese.trim()
      : current.japanese;
  const nextSimpleAlternative =
    patch.simpleAlternative !== undefined
      ? patch.simpleAlternative.trim() || undefined
      : current.simpleAlternative;
  const nextNuanceNote =
    typeof patch.nuanceNote === 'string' ? patch.nuanceNote.trim() : current.nuanceNote;
  const nextPromptEn =
    patch.promptEn !== undefined ? patch.promptEn.trim() || undefined : current.promptEn;

  const contentChanged =
    nextEnglish !== current.english ||
    nextJapanese !== current.japanese ||
    nextSimpleAlternative !== current.simpleAlternative ||
    nextNuanceNote !== current.nuanceNote ||
    nextPromptEn !== current.promptEn;

  let nextItem: PhraseItem = {
    ...current,
    english: nextEnglish,
    japanese: nextJapanese,
    ...(nextSimpleAlternative ? { simpleAlternative: nextSimpleAlternative } : { simpleAlternative: undefined }),
    nuanceNote: nextNuanceNote,
    ...(nextPromptEn ? { promptEn: nextPromptEn } : { promptEn: undefined }),
    ...(contentChanged ? { contentUpdatedAt: now } : {}),
    ...(patch.polishedAt !== undefined ? { polishedAt: patch.polishedAt } : {}),
    ...(patch.polishedByModel !== undefined ? { polishedByModel: patch.polishedByModel } : {}),
  };

  if (!nextItem.simpleAlternative) {
    delete nextItem.simpleAlternative;
  }
  if (!nextItem.promptEn) {
    delete nextItem.promptEn;
  }

  const nextKey = normalizePhraseKey(nextItem.english);
  const dupIndex = existing.findIndex(
    (item) => item.id !== targetId && normalizePhraseKey(item.english) === nextKey
  );

  if (dupIndex !== -1) {
    const duplicate = existing[dupIndex];
    const mergedReview = mergeDuplicateReviewState(nextItem, duplicate);
    nextItem = {
      ...nextItem,
      ...mergedReview,
      simpleAlternative: nextItem.simpleAlternative || duplicate.simpleAlternative,
      nuanceNote: nextItem.nuanceNote || duplicate.nuanceNote,
      promptEn: nextItem.promptEn || duplicate.promptEn,
      reviewKind: nextItem.reviewKind ?? duplicate.reviewKind,
      createdByModel: nextItem.createdByModel ?? duplicate.createdByModel,
    };
    const nextList = existing
      .map((item) => (item.id === targetId ? nextItem : item))
      .filter((item) => item.id !== duplicate.id);
    return { phrases: nextList, updated: nextItem, removedDuplicateId: duplicate.id };
  }

  const nextList = existing.map((item) => (item.id === targetId ? nextItem : item));
  return { phrases: nextList, updated: nextItem };
}

export function markPhrasesAudited(
  existing: PhraseItem[],
  ids: string[],
  modelLabel: string,
  now = Date.now()
): { phrases: PhraseItem[]; changed: PhraseItem[] } {
  const idSet = new Set(ids);
  if (idSet.size === 0) {
    return { phrases: existing, changed: [] };
  }
  const changed: PhraseItem[] = [];
  const phrases = existing.map((item) => {
    if (!idSet.has(item.id)) return item;
    const stamped: PhraseItem = {
      ...item,
      polishedAt: now,
      polishedByModel: modelLabel,
    };
    changed.push(stamped);
    return stamped;
  });
  return { phrases, changed };
}
