import { describe, expect, it } from 'vitest';
import { computeStudyAnalytics } from '../analytics/analytics';
import { DAY_MS } from '../phrasebook/fsrs';
import type { PhraseItem, SessionRecord } from '../types';

describe('Study analytics engine', () => {
  it('computes streaks, 84-day heatmap, weekly trend, memory breakdown, and pronunciation hotspots', () => {
    const now = new Date('2026-12-27T12:00:00').getTime();

    const makeSession = (id: string, daysAgo: number, turns: number, withThIssue = false): SessionRecord => ({
      id,
      scenarioId: 'cafe-order',
      scenarioTitleJa: 'カフェ注文',
      category: 'daily',
      level: 'beginner',
      startedAt: now - daysAgo * DAY_MS,
      endedAt: now - daysAgo * DAY_MS + 5 * 60 * 1000,
      userTurnCount: turns,
      coachHelpCount: 1,
      savedPhraseCount: 1,
      messages: withThIssue
        ? [
            {
              id: `m-${id}`,
              sender: 'user',
              text: 'thank you',
              timestamp: now - daysAgo * DAY_MS,
              mode: 'roleplay',
              pronunciationFeedback: {
                score: 70,
                clarityLabel: 'good',
                summaryJa: 'THを意識しましょう',
                issues: [
                  { word: 'thank', heardAs: 'sank', tipJa: '舌を歯の間に軽く挟むTHの音' },
                  { word: 'latte', heardAs: 'ratte', tipJa: 'Lの音は舌先を歯の裏へ' },
                ],
              },
            },
          ]
        : [],
    });

    const sessions: SessionRecord[] = [
      makeSession('s1', 0, 4, true),
      makeSession('s2', 1, 3, true),
      makeSession('s3', 2, 2, false),
      makeSession('s4', 5, 5, false),
    ];

    const phrases: PhraseItem[] = [
      {
        id: 'p1',
        english: 'Thank you',
        japanese: 'ありがとう',
        nuanceNote: '',
        scenarioId: 'cafe-order',
        scenarioTitleJa: 'カフェ',
        source: 'coach',
        createdAt: now - 3 * DAY_MS,
        lastReviewedAt: now - 1 * DAY_MS,
        nextReviewAt: now + 20 * DAY_MS,
        reviewCount: 4,
        masteryLevel: 3,
        fsrs: {
          stability: 20,
          difficulty: 4.5,
          elapsedDays: 2,
          scheduledDays: 20,
          reps: 4,
          lapses: 0,
          state: 'review',
        },
      },
      {
        id: 'p2',
        english: 'Excuse me',
        japanese: 'すみません',
        nuanceNote: '',
        scenarioId: 'cafe-order',
        scenarioTitleJa: 'カフェ',
        source: 'coach',
        createdAt: now - 1 * DAY_MS,
        lastReviewedAt: null,
        nextReviewAt: now - 1000,
        reviewCount: 0,
        masteryLevel: 0,
      },
    ];

    const result = computeStudyAnalytics(sessions, phrases, now);
    expect(result.streakDays).toBe(3);
    expect(result.longestStreakDays).toBe(3);
    expect(result.totalUserTurns).toBe(14);
    expect(result.totalStudyMinutes).toBe(20);
    expect(result.heatmap).toHaveLength(84);
    expect(result.weeklyTrend).toHaveLength(6);
    expect(result.memoryBreakdown.total).toBe(2);
    expect(result.memoryBreakdown.dueNow).toBe(1);
    expect(result.memoryBreakdown.longTerm).toBe(1);
    expect(result.memoryBreakdown.newOrWeak).toBe(1);
    expect(result.pronunciationHotspots.length).toBeGreaterThanOrEqual(2);
    expect(result.pronunciationHotspots[0].label).toBe('TH の音');
    expect(result.pronunciationHotspots[0].count).toBe(2);
  });
});
