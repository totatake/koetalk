import type { FsrsCardData, FsrsState, PhraseItem, ReviewEvalResponse, ReviewRating } from '../types';

export const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const TEN_MINUTES_MS = 10 * MINUTE_MS;

export const FSRS_FACTOR = 19 / 81;
export const FSRS_DECAY = -0.5;
export const DEFAULT_RETENTION = 0.9;

export const FSRS_WEIGHTS = [
  0.4072, 1.1829, 3.1262, 15.4722, 7.2102, 0.5316, 1.0651, 0.0234, 1.616, 0.1544, 1.0824, 1.9813,
  0.0953, 0.2975, 2.2042, 0.2407, 2.9466, 0.5034, 0.6567,
] as const;

const VALID_STATES = new Set<FsrsState>(['new', 'learning', 'review', 'relearning']);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals = 4): number {
  const pow = 10 ** decimals;
  return Math.round(value * pow) / pow;
}

function initialDifficulty(rating: ReviewRating): number {
  const w = FSRS_WEIGHTS;
  return clamp(w[4] - Math.exp(w[5] * (rating - 1)) + 1, 1, 10);
}

function initialStability(rating: ReviewRating): number {
  return Math.max(0.1, FSRS_WEIGHTS[rating - 1]);
}

function nextDifficulty(currentDifficulty: number, rating: ReviewRating): number {
  const w = FSRS_WEIGHTS;
  const d0 = initialDifficulty(3);
  const next = currentDifficulty - w[6] * (rating - 3);
  return clamp(w[7] * d0 + (1 - w[7]) * next, 1, 10);
}

function forgettingCurve(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  const r = (1 + (FSRS_FACTOR * Math.max(0, elapsedDays)) / Math.max(0.1, stability)) ** FSRS_DECAY;
  return clamp(r, 0, 1);
}

function stabilityToIntervalDays(stability: number, desiredRetention = DEFAULT_RETENTION): number {
  const raw =
    (Math.max(0.1, stability) / FSRS_FACTOR) * (desiredRetention ** (1 / FSRS_DECAY) - 1);
  return Math.max(1, Math.min(365, Math.round(raw)));
}

export function isValidFsrsCard(raw: unknown): raw is FsrsCardData {
  if (!raw || typeof raw !== 'object') return false;
  const c = raw as Record<string, unknown>;
  return (
    typeof c.stability === 'number' &&
    Number.isFinite(c.stability) &&
    c.stability >= 0 &&
    typeof c.difficulty === 'number' &&
    Number.isFinite(c.difficulty) &&
    c.difficulty >= 1 &&
    c.difficulty <= 10 &&
    typeof c.elapsedDays === 'number' &&
    Number.isFinite(c.elapsedDays) &&
    c.elapsedDays >= 0 &&
    typeof c.scheduledDays === 'number' &&
    Number.isFinite(c.scheduledDays) &&
    c.scheduledDays >= 0 &&
    typeof c.reps === 'number' &&
    Number.isFinite(c.reps) &&
    c.reps >= 0 &&
    typeof c.lapses === 'number' &&
    Number.isFinite(c.lapses) &&
    c.lapses >= 0 &&
    typeof c.state === 'string' &&
    VALID_STATES.has(c.state as FsrsState)
  );
}

export function ensureFsrsCard(phrase: PhraseItem): FsrsCardData {
  if (isValidFsrsCard(phrase.fsrs)) {
    return phrase.fsrs;
  }

  if (phrase.masteryLevel === 0) {
    return {
      stability: 0,
      difficulty: 5.0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: phrase.reviewCount,
      lapses: 0,
      state: 'new',
    };
  }

  const legacyDays: Record<1 | 2 | 3, number> = { 1: 1, 2: 3, 3: 7 };
  const s = legacyDays[phrase.masteryLevel];
  return {
    stability: s,
    difficulty: 5.0,
    elapsedDays: 0,
    scheduledDays: s,
    reps: Math.max(1, phrase.reviewCount),
    lapses: 0,
    state: 'review',
  };
}

export function calculateRetrievability(phrase: PhraseItem, now = Date.now()): number {
  const card = ensureFsrsCard(phrase);
  if (card.state === 'new' && card.stability <= 0) {
    return 0;
  }
  const referenceTs = phrase.lastReviewedAt ?? phrase.createdAt;
  const elapsedDays = Math.max(0, (now - referenceTs) / DAY_MS);
  return forgettingCurve(elapsedDays, card.stability);
}

export function formatIntervalJa(ms: number): string {
  const safeMs = Math.max(MINUTE_MS, ms);
  const minutes = Math.round(safeMs / MINUTE_MS);
  if (minutes < 60) {
    return `${minutes}分後`;
  }
  const hours = Math.round(safeMs / (60 * MINUTE_MS));
  if (hours < 24) {
    return `${hours}時間後`;
  }
  const days = Math.round(safeMs / DAY_MS);
  if (days < 30) {
    return `${days}日後`;
  }
  const months = Math.max(1, Math.round(days / 30));
  return `約${months}ヶ月後`;
}

function computeRecallStability(
  stability: number,
  difficulty: number,
  retrievability: number,
  rating: 2 | 3 | 4
): number {
  const w = FSRS_WEIGHTS;
  const hardPenalty = rating === 2 ? w[15] : 1;
  const easyBonus = rating === 4 ? w[16] : 1;
  const factor =
    Math.exp(w[8]) *
      (11 - difficulty) *
      Math.max(0.1, stability) ** -w[9] *
      (Math.exp(w[10] * (1 - retrievability)) - 1) *
      hardPenalty *
      easyBonus +
    1;
  return Math.max(0.2, Math.max(0.1, stability) * factor);
}

function computeForgetStability(
  stability: number,
  difficulty: number,
  retrievability: number
): number {
  const w = FSRS_WEIGHTS;
  const next =
    w[11] *
    difficulty ** -w[12] *
    ((Math.max(0.1, stability) + 1) ** w[13] - 1) *
    Math.exp(w[14] * (1 - retrievability));
  return Math.max(0.2, Math.min(Math.max(0.2, stability), next));
}

function computeShortTermStability(stability: number, rating: 2 | 3 | 4): number {
  const w = FSRS_WEIGHTS;
  return Math.max(0.2, Math.max(0.1, stability) * Math.exp(w[17] * (rating - 3 + w[18])));
}

function deriveMasteryLevel(stability: number, rating: ReviewRating): 0 | 1 | 2 | 3 {
  if (rating === 1) return 0;
  if (stability >= 14) return 3;
  if (stability >= 3) return 2;
  return 1;
}

export type FsrsScheduleResult = {
  fsrs: FsrsCardData;
  nextReviewAt: number;
  intervalMs: number;
  intervalLabelJa: string;
  masteryLevel: 0 | 1 | 2 | 3;
};

export function scheduleFsrsReview(
  phrase: PhraseItem,
  rating: ReviewRating,
  now = Date.now()
): FsrsScheduleResult {
  const current = ensureFsrsCard(phrase);
  const referenceTs = phrase.lastReviewedAt ?? phrase.createdAt;
  const elapsedDays = current.state === 'new' ? 0 : Math.max(0, (now - referenceTs) / DAY_MS);
  const retrievability =
    current.state === 'new' ? 0 : forgettingCurve(elapsedDays, current.stability);

  let nextStability: number;
  let nextDiff: number;
  let nextState: FsrsState;
  let nextLapses = current.lapses;
  let intervalMs: number;

  if (current.state === 'new') {
    nextStability = initialStability(rating);
    nextDiff = initialDifficulty(rating);
    if (rating === 1) {
      nextState = 'learning';
      nextLapses += 1;
      intervalMs = TEN_MINUTES_MS;
    } else if (rating === 2) {
      nextState = 'learning';
      intervalMs = 12 * 60 * MINUTE_MS;
    } else if (rating === 3) {
      nextState = 'review';
      const days = Math.max(1, stabilityToIntervalDays(nextStability));
      intervalMs = days * DAY_MS;
    } else {
      nextState = 'review';
      const days = Math.max(4, stabilityToIntervalDays(nextStability));
      intervalMs = days * DAY_MS;
    }
  } else {
    nextDiff = nextDifficulty(current.difficulty, rating);
    if (rating === 1) {
      nextLapses += 1;
      nextState = 'relearning';
      nextStability = computeForgetStability(current.stability, nextDiff, retrievability);
      intervalMs = TEN_MINUTES_MS;
    } else {
      nextState = 'review';
      const baseNext =
        elapsedDays < 1
          ? computeShortTermStability(current.stability, rating)
          : computeRecallStability(current.stability, nextDiff, retrievability, rating);

      // Compute monotonic baseline intervals so Hard <= Good < Easy always holds.
      const sHard =
        elapsedDays < 1
          ? computeShortTermStability(current.stability, 2)
          : computeRecallStability(current.stability, nextDiff, retrievability, 2);
      const sGood =
        elapsedDays < 1
          ? computeShortTermStability(current.stability, 3)
          : computeRecallStability(current.stability, nextDiff, retrievability, 3);
      const sEasy =
        elapsedDays < 1
          ? computeShortTermStability(current.stability, 4)
          : computeRecallStability(current.stability, nextDiff, retrievability, 4);

      const dHard = Math.max(1, stabilityToIntervalDays(sHard));
      const dGood = Math.max(dHard, stabilityToIntervalDays(sGood));
      const dEasy = Math.max(dGood + 1, stabilityToIntervalDays(sEasy));

      nextStability = baseNext;
      const days = rating === 2 ? dHard : rating === 3 ? dGood : dEasy;
      intervalMs = Math.min(365, days) * DAY_MS;
    }
  }

  const scheduledDays = roundTo(intervalMs / DAY_MS, 4);
  const fsrs: FsrsCardData = {
    stability: roundTo(nextStability, 4),
    difficulty: roundTo(nextDiff, 4),
    elapsedDays: roundTo(elapsedDays, 4),
    scheduledDays,
    reps: current.reps + 1,
    lapses: nextLapses,
    state: nextState,
  };

  return {
    fsrs,
    nextReviewAt: now + intervalMs,
    intervalMs,
    intervalLabelJa: formatIntervalJa(intervalMs),
    masteryLevel: deriveMasteryLevel(nextStability, rating),
  };
}

export function previewFsrsIntervals(
  phrase: PhraseItem,
  now = Date.now()
): Record<ReviewRating, string> {
  return {
    1: scheduleFsrsReview(phrase, 1, now).intervalLabelJa,
    2: scheduleFsrsReview(phrase, 2, now).intervalLabelJa,
    3: scheduleFsrsReview(phrase, 3, now).intervalLabelJa,
    4: scheduleFsrsReview(phrase, 4, now).intervalLabelJa,
  };
}

export function suggestRatingFromReviewEval(evalRes: ReviewEvalResponse): ReviewRating {
  if (!evalRes.passed) return 1;
  const pf = evalRes.pronunciationFeedback;
  if (pf) {
    if (pf.clarityLabel === 'needs_work' || pf.score < 70) return 2;
    if (pf.score >= 88 || (pf.clarityLabel === 'excellent' && pf.issues.length === 0)) return 4;
  }
  return 3;
}
