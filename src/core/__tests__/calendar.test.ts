import { describe, expect, it } from 'vitest';
import {
  buildMonthlyStudyCalendar,
  computeTodayGoalProgress,
  toLocalDateKey,
} from '../analytics/calendar';
import type { PhraseItem, SessionRecord } from '../types';

function makeSession(id: string, startedAt: number, durationMin: number): SessionRecord {
  return {
    id,
    scenarioId: 'cafe-order',
    scenarioTitleJa: 'カフェ注文',
    category: 'daily',
    level: 'beginner',
    startedAt,
    endedAt: startedAt + durationMin * 60 * 1000,
    messages: [],
    userTurnCount: 3,
    coachHelpCount: 0,
    savedPhraseCount: 1,
  };
}

function makePhrase(
  id: string,
  english: string,
  lastReviewedAt: number | null,
  nextReviewAt: number
): PhraseItem {
  return {
    id,
    english,
    japanese: `訳: ${english}`,
    nuanceNote: '',
    scenarioId: 'cafe-order',
    scenarioTitleJa: 'カフェ',
    source: 'coach',
    createdAt: nextReviewAt - 86_400_000,
    lastReviewedAt,
    nextReviewAt,
    reviewCount: lastReviewedAt ? 1 : 0,
    masteryLevel: lastReviewedAt ? 1 : 0,
  };
}

describe('In-app study calendar & daily goal tracker', () => {
  it('computes today goal progress from session minutes and reviewed phrases', () => {
    const now = new Date('2026-12-27T15:00:00').getTime();
    const sessions = [
      makeSession('s-today', now - 2 * 60 * 60 * 1000, 3),
      makeSession('s-yesterday', now - 26 * 60 * 60 * 1000, 10),
    ];
    const phrases = [
      makePhrase('p1', 'To go, please.', now - 60 * 60 * 1000, now + 86_400_000),
      makePhrase('p2', 'Iced latte, please.', now - 30 * 60 * 1000, now + 86_400_000),
    ];

    const progress = computeTodayGoalProgress(sessions, phrases, 5, now);
    expect(progress.todaySessions).toBe(1);
    expect(progress.todayReviewedCount).toBe(2);
    expect(progress.todayMinutes).toBe(5);
    expect(progress.remainingMinutes).toBe(0);
    expect(progress.progressPct).toBe(100);
    expect(progress.achieved).toBe(true);
  });

  it('buckets overdue FSRS phrases onto today and future phrases onto their scheduled date', () => {
    const now = new Date('2026-12-27T12:00:00').getTime();
    const todayKey = toLocalDateKey(now);
    const dec29 = new Date('2026-12-29T12:00:00').getTime();
    const dec29Key = toLocalDateKey(dec29);
    const dec20 = new Date('2026-12-20T12:00:00').getTime();
    const dec20Key = toLocalDateKey(dec20);

    const sessions = [makeSession('s-dec20', dec20, 4)];
    const phrases = [
      makePhrase('overdue', 'Excuse me', null, new Date('2026-12-22T09:00:00').getTime()),
      makePhrase('future', 'Sounds great', now, dec29),
    ];

    const cal = buildMonthlyStudyCalendar(sessions, phrases, 2026, 11, now);
    expect(cal.monthLabelJa).toBe('2026年12月');
    expect(cal.days).toHaveLength(31);
    expect(cal.leadingBlanks).toBe(2); // Dec 1, 2026 is Tuesday

    const todayCell = cal.days.find((d) => d.dateKey === todayKey);
    expect(todayCell?.isToday).toBe(true);
    expect(todayCell?.duePhraseCount).toBe(1);
    expect(todayCell?.duePhrases[0].id).toBe('overdue');
    expect(todayCell?.reviewedCount).toBe(1);

    const dec29Cell = cal.days.find((d) => d.dateKey === dec29Key);
    expect(dec29Cell?.duePhraseCount).toBe(1);
    expect(dec29Cell?.duePhrases[0].id).toBe('future');

    const dec20Cell = cal.days.find((d) => d.dateKey === dec20Key);
    expect(dec20Cell?.sessionCount).toBe(1);
    expect(dec20Cell?.studiedMinutes).toBe(4);
  });

  it('does not leak overdue phrases into past/other months', () => {
    const now = new Date('2026-12-27T12:00:00').getTime();
    const phrases = [
      makePhrase('overdue', 'Excuse me', null, new Date('2026-11-10T09:00:00').getTime()),
    ];

    const novCal = buildMonthlyStudyCalendar([], phrases, 2026, 10, now);
    expect(novCal.days.every((d) => d.duePhraseCount === 0)).toBe(true);
  });
});
