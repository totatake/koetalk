export const PRONUNCIATION_DRILL_PREFIX = 'pronunciation-drill:';
export const QUICK_REACTION_PREFIX = 'quick-reaction:';
export const COMPRESSED_SPEAKING_PREFIX = 'compressed-speaking:';

export function isSpecialDrillScenarioId(scenarioId: string): boolean {
  return (
    scenarioId.startsWith(PRONUNCIATION_DRILL_PREFIX) ||
    scenarioId.startsWith(QUICK_REACTION_PREFIX) ||
    scenarioId.startsWith(COMPRESSED_SPEAKING_PREFIX)
  );
}

export type FillerChip = {
  english: string;
  japanese: string;
};

export const FILLER_CHIPS: FillerChip[] = [
  { english: 'Let me think...', japanese: 'ええと…' },
  { english: 'Well, actually...', japanese: '実はですね…' },
  { english: "That's a good question.", japanese: 'いい質問ですね' },
  { english: 'Give me a second.', japanese: '少し考えさせて' },
];

export type ReactionStats = {
  count: number;
  avgMs: number | null;
  within3sCount: number;
  summaryJa: string | null;
};

export function formatReactionSeconds(ms: number): string {
  const clamped = Math.min(99900, Math.max(100, Number.isFinite(ms) ? ms : 100));
  return `${(clamped / 1000).toFixed(1)}秒`;
}

export function computeReactionStats(latenciesMs: number[]): ReactionStats {
  const valid = latenciesMs.filter(
    (ms) => typeof ms === 'number' && Number.isFinite(ms) && ms >= 100 && ms <= 60000
  );
  if (valid.length === 0) {
    return {
      count: 0,
      avgMs: null,
      within3sCount: 0,
      summaryJa: null,
    };
  }

  const avgMs = Math.round(valid.reduce((sum, v) => sum + v, 0) / valid.length);
  const within3sCount = valid.filter((v) => v <= 3000).length;

  let summaryJa: string;
  if (avgMs <= 3000) {
    summaryJa = '反応が速く、テンポよく切り出せています！';
  } else if (avgMs <= 5500) {
    summaryJa = '落ち着いた良いペースです。3秒以内の出だしを目指してみましょう。';
  } else {
    summaryJa = 'まず1語目（つなぎ言葉でもOK）を早めに出すと一気に楽になります。';
  }

  return {
    count: valid.length,
    avgMs,
    within3sCount,
    summaryJa,
  };
}

export function computeWordsPerMinute(
  transcript: string,
  durationMs: number
): { wordCount: number; wpm: number } {
  const matches = transcript.match(/[a-zA-Z0-9']+/g);
  const wordCount = matches ? matches.length : 0;
  const safeDurationMs = Math.max(1000, Number.isFinite(durationMs) ? durationMs : 1000);
  const wpm = Math.round(wordCount / (safeDurationMs / 60000));
  return { wordCount, wpm };
}
