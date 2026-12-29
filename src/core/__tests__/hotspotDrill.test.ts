import { describe, expect, it } from 'vitest';
import { computeStudyAnalytics } from '../analytics/analytics';
import {
  buildPronunciationDrill,
  createPronunciationDrillSessionRecord,
  STARTER_PRONUNCIATION_HOTSPOTS,
} from '../pronunciation/hotspotDrill';
import type { SessionRecord } from '../types';

function makeIssueSession(overrides: Partial<SessionRecord> = {}): SessionRecord {
  const ts = 1_760_000_000_000;
  return {
    id: 'session-th-1',
    scenarioId: 'cafe-order',
    scenarioTitleJa: 'カフェでカスタマイズ注文',
    category: 'daily',
    level: 'beginner',
    startedAt: ts,
    endedAt: ts + 60_000,
    userTurnCount: 2,
    coachHelpCount: 0,
    savedPhraseCount: 0,
    messages: [
      {
        id: 'm1',
        sender: 'user',
        text: 'I think three cups please.',
        timestamp: ts + 20_000,
        mode: 'roleplay',
        inputKind: 'audio',
        detectedLanguage: 'en',
        pronunciationFeedback: {
          score: 68,
          clarityLabel: 'needs_work',
          summaryJa: 'TH の音に注意しましょう。',
          issues: [
            {
              word: 'three',
              heardAs: 'sree',
              tipJa: '舌先を歯に軽く触れて息を抜く TH の音にしましょう。',
            },
          ],
        },
      },
      {
        id: 'm2',
        sender: 'user',
        text: 'Thank you very much.',
        timestamp: ts + 40_000,
        mode: 'roleplay',
        inputKind: 'audio',
        detectedLanguage: 'en',
        pronunciationFeedback: {
          score: 72,
          clarityLabel: 'good',
          summaryJa: '全体的に伝わりやすいです。',
          issues: [
            {
              word: 'Thank',
              heardAs: 'sank',
              tipJa: '舌を歯の間に軽く触れる TH の音を意識しましょう。',
            },
          ],
        },
      },
    ],
    ...overrides,
  };
}

describe('Pronunciation hotspot drill (Phase 6-1)', () => {
  it('pulls past failed sentences from sessions and pads with curated minimal-pair items up to 4', () => {
    const session = makeIssueSession();
    const drill = buildPronunciationDrill(STARTER_PRONUNCIATION_HOTSPOTS[0], [session]);

    expect(drill.hotspotLabel).toBe('TH の音');
    expect(drill.items).toHaveLength(4);
    expect(drill.items[0].fromHistory).toBe(true);
    expect(drill.items[0].english).toBe('Thank you very much.');
    expect(drill.items[1].fromHistory).toBe(true);
    expect(drill.items[1].english).toBe('I think three cups please.');
    expect(drill.items[2].fromHistory).toBe(false);
    expect(drill.items[3].fromHistory).toBe(false);
  });

  it('builds 3-4 valid fallback items for custom/unknown word hotspots', () => {
    const drill = buildPronunciationDrill(
      {
        label: 'schedule',
        count: 2,
        sampleWords: ['schedule'],
        tipJa: '強勢を最初の音節に置きます。',
      },
      []
    );

    expect(drill.items.length).toBeGreaterThanOrEqual(3);
    expect(drill.items.length).toBeLessThanOrEqual(4);
    expect(drill.items.some((item) => item.english.toLowerCase().includes('schedule'))).toBe(true);
  });

  it('marks hotspot improving when a newer drill averages >= 85 without inflating issue counts', () => {
    const issueSession = makeIssueSession();
    const drillRecord = createPronunciationDrillSessionRecord({
      hotspotLabel: 'TH の音',
      startedAt: issueSession.endedAt + 10_000,
      endedAt: issueSession.endedAt + 70_000,
      attempts: [
        {
          targetEnglish: 'I think this is the right path.',
          userTranscript: 'I think this is the right path.',
          pronunciationFeedback: {
            score: 88,
            clarityLabel: 'excellent',
            summaryJa: 'とてもクリアです！',
            issues: [
              {
                word: 'think',
                heardAs: 'think',
                tipJa: '舌を歯に軽く触れる TH の音が良好です。',
              },
            ],
          },
        },
        {
          targetEnglish: 'Thank you for those three ideas.',
          userTranscript: 'Thank you for those three ideas.',
          pronunciationFeedback: {
            score: 86,
            clarityLabel: 'excellent',
            summaryJa: '自然な発音です。',
            issues: [],
          },
        },
      ],
    });

    const analytics = computeStudyAnalytics([issueSession, drillRecord], [], drillRecord.endedAt + 1000);
    const thSpot = analytics.pronunciationHotspots.find((h) => h.label === 'TH の音');

    expect(thSpot).toBeDefined();
    expect(thSpot?.count).toBe(2);
    expect(thSpot?.improving).toBe(true);
    expect(thSpot?.lastDrillScore).toBe(87);
  });
});
