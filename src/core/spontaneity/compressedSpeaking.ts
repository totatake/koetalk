import type { ChatMessage, SessionRecord } from '../types';
import { COMPRESSED_SPEAKING_PREFIX, computeWordsPerMinute } from './metrics';

export const COMPRESSED_ROUND_SECONDS = [45, 30, 20] as const;

export type CompressedTopic = {
  id: string;
  titleJa: string;
  promptJa: string;
  keywordsEn: string[];
};

export const COMPRESSED_TOPICS: CompressedTopic[] = [
  {
    id: 'today-summary',
    titleJa: '今日やったこと',
    promptJa: '朝から今まで何をしていたか、順番に話してみよう',
    keywordsEn: ['first', 'then', 'after that'],
  },
  {
    id: 'favorite-cafe',
    titleJa: 'お気に入りの店',
    promptJa: 'よく行くお店や好きな食べ物の魅力を伝えてみよう',
    keywordsEn: ['favorite', 'delicious', 'atmosphere'],
  },
  {
    id: 'recent-movie',
    titleJa: '最近観た映画・動画',
    promptJa: 'ストーリーや面白かったポイントを簡単に紹介してみよう',
    keywordsEn: ['story', 'exciting', 'recommend'],
  },
  {
    id: 'weekend-plan',
    titleJa: '次の週末の予定',
    promptJa: 'やりたいことや休みたい理由を気軽に話してみよう',
    keywordsEn: ['plan to', 'relax', 'looking forward'],
  },
  {
    id: 'work-focus',
    titleJa: '今週がんばっていること',
    promptJa: '仕事や勉強で進めていることと今の気分を話してみよう',
    keywordsEn: ['working on', 'challenge', 'almost done'],
  },
  {
    id: 'best-trip',
    titleJa: '思い出に残る旅行',
    promptJa: '一番良かった場所や体験をひとつ挙げて語ってみよう',
    keywordsEn: ['visited', 'amazing', 'want to go back'],
  },
  {
    id: 'good-habit',
    titleJa: '続けてよかった習慣',
    promptJa: '最近続けていることと、どんな変化があったか話してみよう',
    keywordsEn: ['every day', 'started', 'feel better'],
  },
  {
    id: 'recommend-japan',
    titleJa: '海外の友達におすすめしたい場所',
    promptJa: '日本の好きなスポットや料理を 1 つ紹介してみよう',
    keywordsEn: ['famous for', 'easy to visit', 'you should try'],
  },
];

export type CompressedRoundResult = {
  targetSeconds: number;
  durationMs: number;
  transcript?: string;
};

export type CompressedSpeakingRoundSummary = {
  targetSeconds: number;
  durationSec: number;
  wordCount: number | null;
  wpm: number | null;
};

export type CompressedSpeakingSummary = {
  topicJa: string;
  rounds: CompressedSpeakingRoundSummary[];
  wpmDelta: number | null;
  messageJa: string;
};

export function buildCompressedSpeakingSummary(
  topicJa: string,
  rounds: CompressedRoundResult[]
): CompressedSpeakingSummary {
  const roundSummaries: CompressedSpeakingRoundSummary[] = rounds.map((r) => {
    const durationSec = Math.round(Math.max(0, r.durationMs) / 100) / 10;
    const text = r.transcript?.trim() ?? '';
    if (!text) {
      return {
        targetSeconds: r.targetSeconds,
        durationSec,
        wordCount: null,
        wpm: null,
      };
    }
    const { wordCount, wpm } = computeWordsPerMinute(text, r.durationMs);
    return {
      targetSeconds: r.targetSeconds,
      durationSec,
      wordCount,
      wpm,
    };
  });

  const firstWpm = roundSummaries[0]?.wpm;
  const lastWpm = roundSummaries[roundSummaries.length - 1]?.wpm;
  const wpmDelta =
    typeof firstWpm === 'number' && typeof lastWpm === 'number' && roundSummaries.length >= 2
      ? lastWpm - firstWpm
      : null;

  let messageJa: string;
  if (wpmDelta !== null && wpmDelta > 0) {
    messageJa = `発話スピードが +${wpmDelta} WPM アップしました！同じ内容を短い時間でスラスラ言い切れています。`;
  } else if (wpmDelta !== null) {
    messageJa = '3回話し切ったことで、頭の中で英語の塊が整理されてきました。次回は言い淀まずに繋げてみましょう。';
  } else {
    messageJa = '45秒 → 30秒 → 20秒の3周完了です！録音を聞き比べて、出だしのスムーズさの変化を確かめてみましょう。';
  }

  return {
    topicJa,
    rounds: roundSummaries,
    wpmDelta,
    messageJa,
  };
}

export function createCompressedSpeakingSessionRecord(params: {
  topicJa: string;
  startedAt: number;
  endedAt: number;
  rounds: CompressedRoundResult[];
}): SessionRecord {
  const messages: ChatMessage[] = params.rounds.map((r, idx) => ({
    id: `comp-msg-${params.endedAt}-${idx + 1}`,
    sender: 'user',
    text:
      r.transcript?.trim() ||
      `Round ${idx + 1} (${r.targetSeconds}秒 / 実測 ${Math.round(r.durationMs / 1000)}秒)`,
    timestamp: params.endedAt,
    mode: 'roleplay',
    inputKind: 'audio',
    detectedLanguage: 'en',
  }));

  return {
    id: `comp-${params.endedAt}-${Math.random().toString(36).slice(2, 7)}`,
    scenarioId: `${COMPRESSED_SPEAKING_PREFIX}45-30-20`,
    scenarioTitleJa: `圧縮スピーキング：${params.topicJa}`,
    category: 'freetalk',
    level: 'beginner',
    startedAt: params.startedAt,
    endedAt: Math.max(params.startedAt, params.endedAt),
    messages,
    userTurnCount: params.rounds.length,
    coachHelpCount: 0,
    savedPhraseCount: 0,
  };
}
