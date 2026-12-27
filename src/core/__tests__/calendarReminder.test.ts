import { describe, expect, it } from 'vitest';
import { buildDailyReviewIcs, buildGoogleCalendarUrl } from '../reminder/calendarReminder';

describe('Calendar reminder generators', () => {
  it('generates valid RFC 5545 daily .ics content', () => {
    const ics = buildDailyReviewIcs({
      timeHHMM: '21:30',
      appUrl: 'https://totatake.github.io/koetalk/',
      now: new Date('2026-12-27T10:00:00'),
    });

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('RRULE:FREQ=DAILY');
    expect(ics).toContain('DTSTART:20261227T213000');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('https://totatake.github.io/koetalk/');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('shifts past times to the next day for Google Calendar URL', () => {
    const url = buildGoogleCalendarUrl({
      timeHHMM: '08:00',
      appUrl: 'https://totatake.github.io/koetalk/',
      now: new Date('2026-12-27T10:00:00'),
    });

    expect(url).toContain('https://calendar.google.com/calendar/render?');
    expect(url).toContain('20261228T080000');
    expect(url).toContain('RRULE%3AFREQ%3DDAILY');
  });
});
