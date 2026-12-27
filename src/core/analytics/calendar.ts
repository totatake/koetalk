import type { PhraseItem, SessionRecord } from '../types';

export type TodayGoalProgress = {
  todayMinutes: number;
  goalMinutes: number;
  progressPct: number;
  remainingMinutes: number;
  achieved: boolean;
  todaySessions: number;
  todayReviewedCount: number;
};

export type CalendarDuePhrase = {
  id: string;
  english: string;
  japanese: string;
};

export type CalendarDayCell = {
  dateKey: string;
  day: number;
  isToday: boolean;
  isPast: boolean;
  studiedMinutes: number;
  sessionCount: number;
  reviewedCount: number;
  duePhraseCount: number;
  duePhrases: CalendarDuePhrase[];
};

export type MonthlyStudyCalendar = {
  year: number;
  monthIndex: number;
  monthLabelJa: string;
  leadingBlanks: number;
  days: CalendarDayCell[];
};

export function toLocalDateKey(ts: number): string {
  const d = new Date(ts);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function sessionStudyMinutes(session: SessionRecord): number {
  const rawMinutes = Math.round(Math.max(0, session.endedAt - session.startedAt) / 60000);
  return Math.max(1, rawMinutes);
}

export function computeTodayGoalProgress(
  sessions: SessionRecord[],
  phrases: PhraseItem[],
  dailyGoalMinutes: number,
  now = Date.now()
): TodayGoalProgress {
  const todayKey = toLocalDateKey(now);
  const goalMinutes = Math.min(60, Math.max(1, Math.round(dailyGoalMinutes || 5)));

  let todaySessions = 0;
  let todayMinutes = 0;
  for (const session of sessions) {
    if (toLocalDateKey(session.startedAt) === todayKey) {
      todaySessions += 1;
      todayMinutes += sessionStudyMinutes(session);
    }
  }

  let todayReviewedCount = 0;
  for (const phrase of phrases) {
    if (phrase.lastReviewedAt !== null && toLocalDateKey(phrase.lastReviewedAt) === todayKey) {
      todayReviewedCount += 1;
    }
  }
  todayMinutes += todayReviewedCount;

  const progressPct = Math.min(100, Math.round((todayMinutes / goalMinutes) * 100));
  const remainingMinutes = Math.max(0, goalMinutes - todayMinutes);

  return {
    todayMinutes,
    goalMinutes,
    progressPct,
    remainingMinutes,
    achieved: todayMinutes >= goalMinutes,
    todaySessions,
    todayReviewedCount,
  };
}

export function buildMonthlyStudyCalendar(
  sessions: SessionRecord[],
  phrases: PhraseItem[],
  year: number,
  monthIndex: number,
  now = Date.now()
): MonthlyStudyCalendar {
  const todayDate = new Date(now);
  const todayKey = toLocalDateKey(now);
  const todayStart = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate()).getTime();
  const todayEnd = todayStart + 24 * 60 * 60 * 1000 - 1;

  const firstDay = new Date(year, monthIndex, 1);
  const leadingBlanks = firstDay.getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  const cellMap = new Map<string, CalendarDayCell>();
  const days: CalendarDayCell[] = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const cellDate = new Date(year, monthIndex, day);
    const cellStart = cellDate.getTime();
    const dateKey = toLocalDateKey(cellStart);
    const cell: CalendarDayCell = {
      dateKey,
      day,
      isToday: dateKey === todayKey,
      isPast: cellStart < todayStart,
      studiedMinutes: 0,
      sessionCount: 0,
      reviewedCount: 0,
      duePhraseCount: 0,
      duePhrases: [],
    };
    cellMap.set(dateKey, cell);
    days.push(cell);
  }

  for (const session of sessions) {
    const key = toLocalDateKey(session.startedAt);
    const cell = cellMap.get(key);
    if (!cell) continue;
    cell.sessionCount += 1;
    cell.studiedMinutes += sessionStudyMinutes(session);
  }

  for (const phrase of phrases) {
    if (phrase.lastReviewedAt !== null) {
      const reviewedKey = toLocalDateKey(phrase.lastReviewedAt);
      const reviewedCell = cellMap.get(reviewedKey);
      if (reviewedCell) {
        reviewedCell.reviewedCount += 1;
        reviewedCell.studiedMinutes += 1;
      }
    }

    // Overdue phrases bucket onto today so all pending reviews appear cleanly on today's cell.
    const dueKey =
      phrase.nextReviewAt <= todayEnd ? todayKey : toLocalDateKey(phrase.nextReviewAt);
    const dueCell = cellMap.get(dueKey);
    if (dueCell) {
      dueCell.duePhraseCount += 1;
      dueCell.duePhrases.push({
        id: phrase.id,
        english: phrase.english,
        japanese: phrase.japanese,
      });
    }
  }

  return {
    year,
    monthIndex,
    monthLabelJa: `${year}年${monthIndex + 1}月`,
    leadingBlanks,
    days,
  };
}
