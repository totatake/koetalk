export const DEFAULT_APP_URL = 'https://totatake.github.io/koetalk/';

function parseTimeHHMM(timeHHMM: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeHHMM.trim());
  if (!match) return { hour: 21, minute: 0 };
  const hour = Math.min(23, Math.max(0, Number(match[1])));
  const minute = Math.min(59, Math.max(0, Number(match[2])));
  return { hour, minute };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLocalDateTime(date: Date): string {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  );
}

function formatUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function resolveStartAndEnd(timeHHMM: string, now: Date): { start: Date; end: Date } {
  const { hour, minute } = parseTimeHHMM(timeHHMM);
  const start = new Date(now.getTime());
  start.setHours(hour, minute, 0, 0);
  if (start.getTime() <= now.getTime()) {
    start.setDate(start.getDate() + 1);
  }
  const end = new Date(start.getTime() + 5 * 60 * 1000);
  return { start, end };
}

function escapeIcsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

export type CalendarReminderOptions = {
  timeHHMM: string;
  appUrl?: string;
  now?: Date;
};

export function buildDailyReviewIcs(options: CalendarReminderOptions): string {
  const now = options.now ?? new Date();
  const appUrl = options.appUrl?.trim() || DEFAULT_APP_URL;
  const { start, end } = resolveStartAndEnd(options.timeHHMM, now);

  const summary = 'KoeTalk 3分復習（英会話）';
  const description = `忘れてしまう前に3問だけ声に出して復習しましょう。\n${appUrl}`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//KoeTalk//Daily Review Reminder//JA',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:koetalk-daily-review-${start.getFullYear()}${pad2(start.getMonth() + 1)}${pad2(start.getDate())}@koetalk`,
    `DTSTAMP:${formatUtcStamp(now)}`,
    `DTSTART:${formatLocalDateTime(start)}`,
    `DTEND:${formatLocalDateTime(end)}`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    `URL:${appUrl}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(summary)}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}

export function buildGoogleCalendarUrl(options: CalendarReminderOptions): string {
  const now = options.now ?? new Date();
  const appUrl = options.appUrl?.trim() || DEFAULT_APP_URL;
  const { start, end } = resolveStartAndEnd(options.timeHHMM, now);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: 'KoeTalk 3分復習（英会話）',
    dates: `${formatLocalDateTime(start)}/${formatLocalDateTime(end)}`,
    details: `忘れてしまう前に3問だけ声に出して復習しましょう。\n${appUrl}`,
    recur: 'RRULE:FREQ=DAILY',
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
