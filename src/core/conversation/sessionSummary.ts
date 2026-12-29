import { computeReactionStats } from '../spontaneity/metrics';
import type { ChatMessage, Scenario } from '../types';

export type BestRephraseItem = {
  original: string;
  better: string;
  explanationJa: string;
  isGreat: boolean;
};

export type SessionSummary = {
  missions: string[];
  completedMissionIndices: number[];
  missionDoneCount: number;
  bestRephrases: BestRephraseItem[];
  avgPronunciationScore: number | null;
  greatTurnCount: number;
  pronunciationSummaryJa: string | null;
  avgReactionMs: number | null;
  reactionSummaryJa: string | null;
};

const BUILTIN_SCENARIO_MISSIONS: Record<string, string[]> = {
  'cafe-order': ['飲み物を注文する', 'カスタムやサイズを伝える', '持ち帰りか店内を答える'],
  'asking-directions': ['行きたい場所を尋ねる', '所要時間や目印を確認する', 'お礼を伝えて締める'],
  'casual-smalltalk': ['自分の予定を話す', '感想や理由を添える', '相手にも質問を返す'],
  'restaurant-dining': ['おすすめを聞いてみる', '料理を注文する', '追加の要望や会計を伝える'],
  'airport-hotel': ['チェックインをお願いする', '部屋への希望を伝える', '朝食や時間を確認する'],
  'work-standup': ['最近の進捗を共有する', '今日の予定や課題を伝える', '協力や確認をお願いする'],
  'weekend-opinion': ['最近好きな話題を出す', '理由や感想をひとこと話す', '相手の意見も聞いてみる'],
  'airport-immigration': ['渡航の目的を答える', '滞在日数を伝える', '宿泊先や帰国予定を答える'],
  'shopping-souvenirs': ['探している品を伝える', 'サイズや色を確認する', '購入やお礼を伝える'],
  'taxi-transit': ['目的地を伝える', '所要時間や料金を聞く', '降りる場所やお礼を伝える'],
  'travel-trouble': ['困っている状況を説明する', '対応や確認をお願いする', '見込み時間とお礼を確認する'],
  'business-intro': ['名前と担当を自己紹介する', '在籍期間や経験を話す', 'よろしくお願いしますと締める'],
  'meeting-scheduling': ['都合のよい日時を提案する', 'リスケや別案を相談する', '確定した予定を確認する'],
  'feedback-discussion': ['相手の提案の良い点を認める', '改善案をやわらかく伝える', '次の進め方を合意する'],
  'job-interview': ['自分の強みを伝える', '具体的な経験を1つ話す', '意欲や質問で締めくくる'],
  'food-movies-favorites': ['好きな作品を1つ紹介する', 'どこが好きか理由を話す', '相手のおすすめを聞く'],
  'travel-memories': ['印象的な場所を話す', '一番良かった体験を伝える', '次に行きたい場所を聞く'],
  'work-life-tech': ['自分の働き方や考えを話す', 'メリットや工夫を伝える', '相手の意見も聞いてみる'],
  'debate-future-trends': ['自分の立場をひとことで言う', '理由や具体例を添える', '違う視点への感想を返す'],
};

const CATEGORY_DEFAULT_MISSIONS: Record<Scenario['category'], string[]> = {
  daily: ['用件をひとことで伝える', '希望や質問を1つ返す', 'お礼を伝えて締めくくる'],
  travel: ['目的や状況を伝える', '時間や条件を確認する', 'お礼を伝えて締めくくる'],
  business: ['結論や用件を先に伝える', '理由や代替案を添える', '次のアクションを確認する'],
  freetalk: ['自分の考えや体験を話す', '理由や感想をひとこと添える', '相手にも質問を返す'],
};

export function getScenarioMissions(scenario: Scenario): string[] {
  if (Array.isArray(scenario.missions) && scenario.missions.length >= 2) {
    return scenario.missions
      .filter((m) => typeof m === 'string' && m.trim().length > 0)
      .map((m) => m.trim())
      .slice(0, 3);
  }
  const builtIn = BUILTIN_SCENARIO_MISSIONS[scenario.id];
  if (builtIn) return builtIn;
  return CATEGORY_DEFAULT_MISSIONS[scenario.category] ?? CATEGORY_DEFAULT_MISSIONS.daily;
}

export function normalizeCompletedMissionIndices(
  raw: unknown,
  missionCount: number
): number[] {
  if (!Array.isArray(raw) || missionCount <= 0) return [];
  const valid = new Set<number>();
  for (const item of raw) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item < missionCount) {
      valid.add(item);
    }
  }
  return Array.from(valid).sort((a, b) => a - b);
}

export function buildSessionSummary(
  messages: ChatMessage[],
  scenario: Scenario,
  completedMissionIndices: number[],
  reactionLatenciesMs: number[] = []
): SessionSummary {
  const missions = getScenarioMissions(scenario);
  const validCompleted = normalizeCompletedMissionIndices(completedMissionIndices, missions.length);
  const userMessages = messages.filter((msg) => msg.sender === 'user');

  const greatTurnCount = userMessages.filter((msg) => msg.grammarFeedback?.isGreat).length;

  const candidates: BestRephraseItem[] = [];
  for (const msg of userMessages) {
    const fb = msg.grammarFeedback;
    if (!fb) continue;
    const better = (fb.naturalAlternative || fb.corrected || '').trim();
    const original = (fb.original || msg.text || '').trim();
    if (!better) continue;
    candidates.push({
      original,
      better,
      explanationJa: (fb.explanationJa || '').trim(),
      isGreat: fb.isGreat,
    });
  }

  // Prioritize meaningful rephrases (!isGreat and changed wording), then great phrases.
  candidates.sort((a, b) => {
    const aChanged = a.better.toLowerCase() !== a.original.toLowerCase();
    const bChanged = b.better.toLowerCase() !== b.original.toLowerCase();
    const aPriority = (!a.isGreat ? 2 : 0) + (aChanged ? 1 : 0);
    const bPriority = (!b.isGreat ? 2 : 0) + (bChanged ? 1 : 0);
    return bPriority - aPriority;
  });

  const seenBetter = new Set<string>();
  const bestRephrases: BestRephraseItem[] = [];
  for (const item of candidates) {
    const key = item.better.toLowerCase();
    if (seenBetter.has(key)) continue;
    seenBetter.add(key);
    bestRephrases.push(item);
    if (bestRephrases.length >= 3) break;
  }

  const scores: number[] = [];
  const issueCounts = new Map<string, { word: string; tipJa: string; count: number }>();

  for (const msg of userMessages) {
    const pf = msg.pronunciationFeedback;
    if (!pf) continue;
    scores.push(pf.score);
    for (const issue of pf.issues) {
      const key = issue.word.trim().toLowerCase();
      if (!key) continue;
      const existing = issueCounts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        issueCounts.set(key, {
          word: issue.word.trim(),
          tipJa: issue.tipJa.trim(),
          count: 1,
        });
      }
    }
  }

  const avgPronunciationScore =
    scores.length > 0
      ? Math.round(scores.reduce((acc, s) => acc + s, 0) / scores.length)
      : null;

  let pronunciationSummaryJa: string | null = null;
  if (avgPronunciationScore !== null) {
    const topIssue = Array.from(issueCounts.values()).sort((a, b) => b.count - a.count)[0];
    if (topIssue && avgPronunciationScore < 90) {
      pronunciationSummaryJa = `平均 ${avgPronunciationScore} 点。次回は「${topIssue.word}」を意識するとさらに通じやすくなります（${topIssue.tipJa}）`;
    } else if (avgPronunciationScore >= 85) {
      pronunciationSummaryJa = `平均 ${avgPronunciationScore} 点。とても聞き取りやすく、自然なリズムで話せました！`;
    } else {
      pronunciationSummaryJa = `平均 ${avgPronunciationScore} 点。お手本を 0.75x で聞きながら語尾を意識するとさらに伸びます。`;
    }
  }

  const reactionStats = computeReactionStats(reactionLatenciesMs);

  return {
    missions,
    completedMissionIndices: validCompleted,
    missionDoneCount: validCompleted.length,
    bestRephrases,
    avgPronunciationScore,
    greatTurnCount,
    pronunciationSummaryJa,
    avgReactionMs: reactionStats.avgMs,
    reactionSummaryJa: reactionStats.summaryJa,
  };
}
