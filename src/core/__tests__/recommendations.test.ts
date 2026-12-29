import { describe, expect, it } from 'vitest';
import { PRONUNCIATION_DRILL_PREFIX } from '../analytics/analytics';
import { DAY_MS } from '../phrasebook/fsrs';
import {
  buildScenarioRecommendations,
  pickSmartRandomScenario,
} from '../scenarios/recommendations';
import { SCENARIOS } from '../scenarios/scenarios';
import type { PhraseItem, SessionRecord } from '../types';

const NOW = 1_760_500_000_000;

function makeSession(overrides: Partial<SessionRecord>): SessionRecord {
  return {
    id: overrides.id ?? 's-1',
    scenarioId: overrides.scenarioId ?? SCENARIOS[0].id,
    scenarioTitleJa: overrides.scenarioTitleJa ?? SCENARIOS[0].titleJa,
    category: overrides.category ?? SCENARIOS[0].category,
    level: overrides.level ?? SCENARIOS[0].level,
    startedAt: overrides.startedAt ?? NOW - DAY_MS,
    endedAt: overrides.endedAt ?? NOW - DAY_MS + 120_000,
    messages: overrides.messages ?? [],
    userTurnCount: overrides.userTurnCount ?? 3,
    coachHelpCount: overrides.coachHelpCount ?? 0,
    savedPhraseCount: overrides.savedPhraseCount ?? 0,
  };
}

function makeDuePhrase(scenarioId: string, id = 'p-1'): PhraseItem {
  return {
    id,
    english: 'Could I have oat milk?',
    japanese: 'オーツミルクにできますか？',
    nuanceNote: '',
    scenarioId,
    scenarioTitleJa: 'テスト',
    source: 'coach',
    createdAt: NOW - 2 * DAY_MS,
    lastReviewedAt: null,
    nextReviewAt: NOW - 1000,
    reviewCount: 0,
    masteryLevel: 0,
  };
}

describe('History-based scenario recommendations (Phase 6-2)', () => {
  it('prioritizes revenge candidates for high coach help or low pronunciation score', () => {
    const target = SCENARIOS[0];
    const second = SCENARIOS[1];
    const sessions = [
      makeSession({
        id: 's-coach',
        scenarioId: target.id,
        category: target.category,
        endedAt: NOW - DAY_MS,
        coachHelpCount: 3,
      }),
      makeSession({
        id: 's-pron',
        scenarioId: second.id,
        category: second.category,
        endedAt: NOW - DAY_MS,
        messages: [
          {
            id: 'm1',
            sender: 'user',
            text: 'Excuse me where is the station',
            timestamp: NOW - DAY_MS,
            mode: 'roleplay',
            pronunciationFeedback: {
              score: 65,
              clarityLabel: 'needs_work',
              summaryJa: 'もう少し練習しましょう。',
              issues: [],
            },
          },
        ],
      }),
    ];

    const recs = buildScenarioRecommendations({
      scenarios: SCENARIOS.slice(0, 4),
      sessions,
      phrases: [],
      now: NOW,
      limit: 2,
    });

    expect(recs[0].reasonKind).toBe('revenge');
    expect(recs[0].scenario.id).toBe(target.id);
    expect(recs[0].badgeLabelJa).toBe('リベンジ');
    expect(recs.some((r) => r.reasonKind === 'unplayed')).toBe(true);
  });

  it('surfaces due_phrase recommendations when FSRS phrases are due for a scenario', () => {
    const target = SCENARIOS[1];
    const recs = buildScenarioRecommendations({
      scenarios: SCENARIOS.slice(0, 3),
      sessions: [],
      phrases: [makeDuePhrase(target.id, 'p1'), makeDuePhrase(target.id, 'p2')],
      now: NOW,
      limit: 2,
    });

    expect(recs[0].reasonKind).toBe('due_phrase');
    expect(recs[0].scenario.id).toBe(target.id);
    expect(recs[0].reasonJa).toContain('2 件');
  });

  it('defaults to unplayed beginner scenarios when history is empty', () => {
    const recs = buildScenarioRecommendations({
      scenarios: SCENARIOS,
      sessions: [],
      phrases: [],
      now: NOW,
      limit: 2,
    });

    expect(recs).toHaveLength(2);
    expect(recs[0].reasonKind).toBe('unplayed');
    expect(recs[0].scenario.level).toBe('beginner');
  });

  it('recommends refresh when all scenarios were played over 3 days ago', () => {
    const pool = SCENARIOS.slice(0, 2);
    const sessions = [
      makeSession({
        id: 'old-1',
        scenarioId: pool[0].id,
        category: pool[0].category,
        endedAt: NOW - 6 * DAY_MS,
      }),
      makeSession({
        id: 'old-2',
        scenarioId: pool[1].id,
        category: pool[1].category,
        endedAt: NOW - 4 * DAY_MS,
      }),
    ];

    const recs = buildScenarioRecommendations({
      scenarios: pool,
      sessions,
      phrases: [],
      now: NOW,
      limit: 2,
    });

    expect(recs[0].reasonKind).toBe('refresh');
    expect(recs[0].scenario.id).toBe(pool[0].id);
    expect(recs[0].reasonJa).toContain('6日ぶり');
  });

  it('pickSmartRandomScenario picks from recommendations and ignores drill sessions', () => {
    const pool = SCENARIOS.slice(0, 4);
    const drillSession = makeSession({
      id: 'drill-ignore',
      scenarioId: `${PRONUNCIATION_DRILL_PREFIX}TH の音`,
      coachHelpCount: 10,
      endedAt: NOW - DAY_MS,
    });
    const duePhrase = makeDuePhrase(pool[2].id);

    const pick = pickSmartRandomScenario({
      pool,
      sessions: [drillSession],
      phrases: [duePhrase],
      now: NOW,
      rng: () => 0,
    });

    expect(pick?.id).toBe(pool[2].id);
  });
});
