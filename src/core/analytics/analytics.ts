import { calculateRetrievability, DAY_MS, ensureFsrsCard } from '../phrasebook/fsrs';
import {
  isSpecialDrillScenarioId,
  PRONUNCIATION_DRILL_PREFIX,
} from '../spontaneity/metrics';
import type { PhraseItem, SessionRecord } from '../types';

export { PRONUNCIATION_DRILL_PREFIX };

export type HeatmapDay = {
  dateKey: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
};

export type WeeklyTrendPoint = {
  label: string;
  turns: number;
  minutes: number;
  sessions: number;
};

export type MemoryBreakdown = {
  total: number;
  dueNow: number;
  newOrWeak: number;
  reviewing: number;
  longTerm: number;
  avgRetentionPct: number;
};

export type PronunciationHotspot = {
  label: string;
  count: number;
  sampleWords: string[];
  tipJa: string;
  improving?: boolean;
  lastDrillScore?: number | null;
};

export type StudyAnalytics = {
  streakDays: number;
  longestStreakDays: number;
  totalSessions: number;
  totalUserTurns: number;
  totalStudyMinutes: number;
  heatmap: HeatmapDay[];
  weeklyTrend: WeeklyTrendPoint[];
  memoryBreakdown: MemoryBreakdown;
  pronunciationHotspots: PronunciationHotspot[];
};

function toLocalDateKey(ts: number): string {
  const d = new Date(ts);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getStartOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function countToHeatLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 5) return 3;
  return 4;
}

export function classifyPronunciationHotspot(word: string, tipJa: string): string {
  const combined = `${word} ${tipJa}`.toLowerCase();
  if (/(\bth\b|舌を.{0,8}歯|歯と歯)/.test(combined)) return 'TH の音';
  if (/(\br\s*[/／・]\s*l\b|\bl\s*[/／・]\s*r\b|巻き舌|舌先を.{0,8}歯の裏|lの音|rの音)/.test(combined)) {
    return 'R / L の区別';
  }
  if (/(\bv\s*[/／・]\s*b\b|\bb\s*[/／・]\s*v\b|下唇.{0,6}(噛|か|触)|vの音)/.test(combined)) {
    return 'V / B の区別';
  }
  if (/(\bf\s*[/／・]\s*h\b|fの音)/.test(combined)) return 'F / H の区別';
  if (/(連結|リンキング|つなげ|リエゾン|linking)/.test(combined)) return '音の連結';
  if (/(母音|カタカナ|語尾|子音止め|final)/.test(combined)) return '語尾・母音の長さ';
  if (/(ストレス|アクセント|強勢|抑揚|リズム|intonation|stress)/.test(combined)) {
    return '強勢・リズム';
  }
  return word.trim().toLowerCase() || '発音クリア度';
}

function computeStreaks(activityDays: Set<string>, todayStartMs: number): {
  current: number;
  longest: number;
} {
  if (activityDays.size === 0) return { current: 0, longest: 0 };

  let current = 0;
  const cursor = new Date(todayStartMs);
  if (!activityDays.has(toLocalDateKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activityDays.has(toLocalDateKey(cursor.getTime()))) {
    current += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const sortedKeys = Array.from(activityDays).sort();
  let longest = 0;
  let run = 0;
  let prevDayMs: number | null = null;

  for (const key of sortedKeys) {
    const [y, m, d] = key.split('-').map(Number);
    const dayMs = new Date(y, m - 1, d).getTime();
    if (prevDayMs !== null && Math.round((dayMs - prevDayMs) / DAY_MS) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prevDayMs = dayMs;
  }

  return { current, longest };
}

export function computeStudyAnalytics(
  sessions: SessionRecord[],
  phrases: PhraseItem[],
  now = Date.now()
): StudyAnalytics {
  const dailyCounts = new Map<string, number>();
  let totalUserTurns = 0;
  let totalDurationMs = 0;

  for (const session of sessions) {
    const key = toLocalDateKey(session.startedAt);
    const weight = Math.max(1, session.userTurnCount);
    dailyCounts.set(key, (dailyCounts.get(key) ?? 0) + weight);
    totalUserTurns += session.userTurnCount;
    totalDurationMs += Math.max(0, session.endedAt - session.startedAt);
  }

  for (const phrase of phrases) {
    if (phrase.lastReviewedAt !== null) {
      const key = toLocalDateKey(phrase.lastReviewedAt);
      dailyCounts.set(key, (dailyCounts.get(key) ?? 0) + 1);
    }
  }

  const todayStart = getStartOfLocalDay(now);
  const activityDays = new Set<string>(
    Array.from(dailyCounts.entries())
      .filter(([, count]) => count > 0)
      .map(([key]) => key)
  );
  const { current: streakDays, longest: longestStreakDays } = computeStreaks(
    activityDays,
    todayStart
  );

  // Build 84-day (12-week) heatmap ending today.
  const heatmap: HeatmapDay[] = [];
  for (let i = 83; i >= 0; i -= 1) {
    const d = new Date(todayStart);
    d.setDate(d.getDate() - i);
    const dateKey = toLocalDateKey(d.getTime());
    const count = dailyCounts.get(dateKey) ?? 0;
    heatmap.push({ dateKey, count, level: countToHeatLevel(count) });
  }

  // Build 6-week trend ending on the current week.
  const todayDate = new Date(todayStart);
  const dayOfWeek = (todayDate.getDay() + 6) % 7; // Monday = 0
  const currentWeekStart = new Date(todayStart);
  currentWeekStart.setDate(currentWeekStart.getDate() - dayOfWeek);

  const weeklyTrend: WeeklyTrendPoint[] = [];
  for (let w = 5; w >= 0; w -= 1) {
    const start = new Date(currentWeekStart);
    start.setDate(start.getDate() - w * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const startMs = start.getTime();
    const endMs = end.getTime();

    let turns = 0;
    let minutesMs = 0;
    let count = 0;
    for (const session of sessions) {
      if (session.startedAt >= startMs && session.startedAt < endMs) {
        turns += session.userTurnCount;
        minutesMs += Math.max(0, session.endedAt - session.startedAt);
        count += 1;
      }
    }

    weeklyTrend.push({
      label: `${start.getMonth() + 1}/${start.getDate()}`,
      turns,
      minutes: Math.round(minutesMs / 60000),
      sessions: count,
    });
  }

  // FSRS memory breakdown.
  let dueNow = 0;
  let newOrWeak = 0;
  let reviewing = 0;
  let longTerm = 0;
  let retentionSum = 0;

  for (const phrase of phrases) {
    const card = ensureFsrsCard(phrase);
    const r = calculateRetrievability(phrase, now);
    retentionSum += r;
    if (phrase.nextReviewAt <= now) dueNow += 1;

    if (card.state === 'new' || card.stability < 3) {
      newOrWeak += 1;
    } else if (card.stability >= 14) {
      longTerm += 1;
    } else {
      reviewing += 1;
    }
  }

  const avgRetentionPct =
    phrases.length > 0 ? Math.round((retentionSum / phrases.length) * 100) : 0;

  // Aggregate PronunciationIssue hotspots from regular sessions only, and track drill progress separately.
  const hotspotMap = new Map<
    string,
    { label: string; count: number; words: Set<string>; tipJa: string; lastIssueAt: number }
  >();
  const latestDrillByLabel = new Map<string, { endedAt: number; avgScore: number }>();

  for (const session of sessions) {
    if (session.scenarioId.startsWith(PRONUNCIATION_DRILL_PREFIX)) {
      const label = session.scenarioId.slice(PRONUNCIATION_DRILL_PREFIX.length);
      const scores = session.messages
        .map((m) => m.pronunciationFeedback?.score)
        .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
      if (label && scores.length > 0) {
        const avgScore = scores.reduce((sum, s) => sum + s, 0) / scores.length;
        const prev = latestDrillByLabel.get(label);
        if (!prev || session.endedAt >= prev.endedAt) {
          latestDrillByLabel.set(label, { endedAt: session.endedAt, avgScore });
        }
      }
      continue;
    }
    if (isSpecialDrillScenarioId(session.scenarioId)) {
      continue;
    }

    for (const msg of session.messages) {
      const issues = msg.pronunciationFeedback?.issues ?? [];
      const issueTime = msg.timestamp || session.endedAt;
      for (const issue of issues) {
        const label = classifyPronunciationHotspot(issue.word, issue.tipJa);
        const existing = hotspotMap.get(label);
        if (existing) {
          existing.count += 1;
          if (issueTime > existing.lastIssueAt) {
            existing.lastIssueAt = issueTime;
          }
          if (existing.words.size < 3 && issue.word.trim()) {
            existing.words.add(issue.word.trim());
          }
        } else {
          const words = new Set<string>();
          if (issue.word.trim()) words.add(issue.word.trim());
          hotspotMap.set(label, {
            label,
            count: 1,
            words,
            tipJa: issue.tipJa.trim(),
            lastIssueAt: issueTime,
          });
        }
      }
    }
  }

  const pronunciationHotspots: PronunciationHotspot[] = Array.from(hotspotMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((entry) => {
      const drill = latestDrillByLabel.get(entry.label);
      return {
        label: entry.label,
        count: entry.count,
        sampleWords: Array.from(entry.words),
        tipJa: entry.tipJa,
        ...(drill
          ? {
              improving: drill.endedAt >= entry.lastIssueAt && drill.avgScore >= 85,
              lastDrillScore: Math.round(drill.avgScore),
            }
          : {}),
      };
    });

  return {
    streakDays,
    longestStreakDays,
    totalSessions: sessions.length,
    totalUserTurns,
    totalStudyMinutes: Math.round(totalDurationMs / 60000),
    heatmap,
    weeklyTrend,
    memoryBreakdown: {
      total: phrases.length,
      dueNow,
      newOrWeak,
      reviewing,
      longTerm,
      avgRetentionPct,
    },
    pronunciationHotspots,
  };
}
