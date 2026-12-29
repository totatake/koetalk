import { PRONUNCIATION_DRILL_PREFIX } from '../analytics/analytics';
import { DAY_MS } from '../phrasebook/fsrs';
import type {
  DifficultyLevel,
  PhraseItem,
  Scenario,
  ScenarioCategory,
  SessionRecord,
} from '../types';

export type RecommendationReasonKind = 'revenge' | 'due_phrase' | 'unplayed' | 'refresh';

export type ScenarioRecommendation = {
  scenario: Scenario;
  reasonKind: RecommendationReasonKind;
  badgeLabelJa: string;
  reasonJa: string;
  score: number;
};

type ScenarioMetrics = {
  playCount: number;
  lastPlayedAt: number;
  lastCoachHelpCount: number;
  pronScoreSum: number;
  pronScoreCount: number;
};

const HOUR_MS = 60 * 60 * 1000;

function detectTypicalLevel(sessions: SessionRecord[]): DifficultyLevel {
  if (sessions.length === 0) return 'beginner';
  const counts: Record<DifficultyLevel, number> = {
    beginner: 0,
    intermediate: 0,
    advanced: 0,
  };
  for (const s of sessions) {
    counts[s.level] += 1;
  }
  let best: DifficultyLevel = 'beginner';
  if (counts.intermediate > counts[best]) best = 'intermediate';
  if (counts.advanced > counts[best]) best = 'advanced';
  return best;
}

export function buildScenarioRecommendations(params: {
  scenarios: Scenario[];
  sessions: SessionRecord[];
  phrases: PhraseItem[];
  now?: number;
  limit?: number;
}): ScenarioRecommendation[] {
  const { scenarios, sessions, phrases, now = Date.now(), limit = 2 } = params;
  if (scenarios.length === 0 || limit <= 0) return [];

  const regularSessions = [...sessions]
    .filter((s) => !s.scenarioId.startsWith(PRONUNCIATION_DRILL_PREFIX))
    .sort((a, b) => a.endedAt - b.endedAt);

  const metricsMap = new Map<string, ScenarioMetrics>();
  const categoryPlayCounts: Record<ScenarioCategory, number> = {
    daily: 0,
    travel: 0,
    business: 0,
    freetalk: 0,
  };

  for (const session of regularSessions) {
    categoryPlayCounts[session.category] += 1;
    const prev = metricsMap.get(session.scenarioId) ?? {
      playCount: 0,
      lastPlayedAt: 0,
      lastCoachHelpCount: 0,
      pronScoreSum: 0,
      pronScoreCount: 0,
    };
    prev.playCount += 1;
    if (session.endedAt >= prev.lastPlayedAt) {
      prev.lastPlayedAt = session.endedAt;
      prev.lastCoachHelpCount = session.coachHelpCount;
    }
    for (const msg of session.messages) {
      const score = msg.pronunciationFeedback?.score;
      if (typeof score === 'number' && Number.isFinite(score)) {
        prev.pronScoreSum += score;
        prev.pronScoreCount += 1;
      }
    }
    metricsMap.set(session.scenarioId, prev);
  }

  const dueCountByScenario = new Map<string, number>();
  for (const phrase of phrases) {
    if (phrase.nextReviewAt <= now && phrase.scenarioId) {
      dueCountByScenario.set(
        phrase.scenarioId,
        (dueCountByScenario.get(phrase.scenarioId) ?? 0) + 1
      );
    }
  }

  const typicalLevel = detectTypicalLevel(regularSessions);
  const candidates: ScenarioRecommendation[] = [];

  for (const scenario of scenarios) {
    const metrics = metricsMap.get(scenario.id);
    const dueCount = dueCountByScenario.get(scenario.id) ?? 0;
    const avgPronScore =
      metrics && metrics.pronScoreCount > 0
        ? Math.round(metrics.pronScoreSum / metrics.pronScoreCount)
        : null;

    if (
      metrics &&
      metrics.playCount > 0 &&
      (metrics.lastCoachHelpCount >= 2 || (avgPronScore !== null && avgPronScore < 80))
    ) {
      const elapsedHours = Math.max(0, now - metrics.lastPlayedAt) / HOUR_MS;
      const cooledBonus = elapsedHours >= 12 ? 12 : 0;
      const score =
        100 +
        cooledBonus +
        (metrics.lastCoachHelpCount >= 2 ? metrics.lastCoachHelpCount * 3 : 0) +
        (avgPronScore !== null && avgPronScore < 80 ? Math.round((80 - avgPronScore) * 0.6) : 0);

      const reasonJa =
        avgPronScore !== null && avgPronScore < 80
          ? `前回の発音平均 ${avgPronScore} 点・再挑戦で定着させましょう`
          : `前回コーチ補助 ${metrics.lastCoachHelpCount} 回・もう1度スムーズに`;

      candidates.push({
        scenario,
        reasonKind: 'revenge',
        badgeLabelJa: 'リベンジ',
        reasonJa,
        score,
      });
      continue;
    }

    if (dueCount >= 1) {
      candidates.push({
        scenario,
        reasonKind: 'due_phrase',
        badgeLabelJa: '復習連動',
        reasonJa: `この場面の要復習フレーズが ${dueCount} 件あります`,
        score: 80 + Math.min(20, dueCount * 4),
      });
      continue;
    }

    if (!metrics || metrics.playCount === 0) {
      const catPlays = categoryPlayCounts[scenario.category] ?? 0;
      const levelMatchBonus = scenario.level === typicalLevel ? 10 : 0;
      const leastPlayedBonus = Math.max(0, 12 - catPlays * 3);
      const reasonJa =
        regularSessions.length === 0
          ? 'まずはこちらの定番シーンから気軽にスタート'
          : catPlays === 0
            ? 'まだ触れていないカテゴリ・気分転換におすすめ'
            : '未体験シーンで表現の幅を広げましょう';

      candidates.push({
        scenario,
        reasonKind: 'unplayed',
        badgeLabelJa: '未体験',
        reasonJa,
        score: 55 + levelMatchBonus + leastPlayedBonus,
      });
      continue;
    }

    const elapsedDays = Math.max(0, now - metrics.lastPlayedAt) / DAY_MS;
    if (elapsedDays >= 3) {
      const daysRounded = Math.floor(elapsedDays);
      candidates.push({
        scenario,
        reasonKind: 'refresh',
        badgeLabelJa: 'おさらい',
        reasonJa: `${daysRounded}日ぶりのおさらいで会話感覚をキープ`,
        score: 35 + Math.min(30, daysRounded * 2),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  // Pick unique scenarios, preferring distinct reason kinds first so suggestions feel varied.
  const picked: ScenarioRecommendation[] = [];
  const usedIds = new Set<string>();
  const usedKinds = new Set<RecommendationReasonKind>();

  for (const item of candidates) {
    if (picked.length >= limit) break;
    if (usedIds.has(item.scenario.id) || usedKinds.has(item.reasonKind)) continue;
    picked.push(item);
    usedIds.add(item.scenario.id);
    usedKinds.add(item.reasonKind);
  }

  for (const item of candidates) {
    if (picked.length >= limit) break;
    if (usedIds.has(item.scenario.id)) continue;
    picked.push(item);
    usedIds.add(item.scenario.id);
  }

  return picked;
}

export function pickSmartRandomScenario(params: {
  pool: Scenario[];
  sessions: SessionRecord[];
  phrases: PhraseItem[];
  now?: number;
  rng?: () => number;
}): Scenario | null {
  const { pool, sessions, phrases, now = Date.now(), rng = Math.random } = params;
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const topRecs = buildScenarioRecommendations({
    scenarios: pool,
    sessions,
    phrases,
    now,
    limit: 3,
  });

  const candidatePool = topRecs.length > 0 ? topRecs.map((r) => r.scenario) : pool;
  const idx = Math.min(
    candidatePool.length - 1,
    Math.max(0, Math.floor(rng() * candidatePool.length))
  );
  return candidatePool[idx] ?? pool[0] ?? null;
}
