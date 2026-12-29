import type { ChatMessage, ScenarioCategory, SessionRecord } from '../types';
import {
  computeReactionStats,
  formatReactionSeconds,
  QUICK_REACTION_PREFIX,
} from './metrics';

export type QuickReactionPrompt = {
  id: string;
  category: ScenarioCategory;
  promptEn: string;
  promptJa: string;
  sampleReply: string;
};

export const QUICK_REACTION_PROMPTS: QuickReactionPrompt[] = [
  {
    id: 'qr-1',
    category: 'freetalk',
    promptEn: 'Did you have a good weekend?',
    promptJa: '良い週末を過ごせましたか？',
    sampleReply: 'Yes, it was great! I just relaxed at home.',
  },
  {
    id: 'qr-2',
    category: 'daily',
    promptEn: 'Sorry, I am running ten minutes late!',
    promptJa: 'ごめん、10分ほど遅れそうです！',
    sampleReply: 'No worries at all! Take your time.',
  },
  {
    id: 'qr-3',
    category: 'daily',
    promptEn: 'Would you like that for here or to go?',
    promptJa: '店内でお召し上がりですか、お持ち帰りですか？',
    sampleReply: 'To go, please. Thanks!',
  },
  {
    id: 'qr-4',
    category: 'daily',
    promptEn: 'How is your day going so far?',
    promptJa: '今日は今のところどんな感じですか？',
    sampleReply: 'Pretty good so far! How about you?',
  },
  {
    id: 'qr-5',
    category: 'freetalk',
    promptEn: 'Have you seen any good movies lately?',
    promptJa: '最近なにか良い映画を観ましたか？',
    sampleReply: 'Yeah, I watched a great comedy last night.',
  },
  {
    id: 'qr-6',
    category: 'business',
    promptEn: 'Do you have a quick minute to talk?',
    promptJa: '今、少しだけお話しできますか？',
    sampleReply: 'Sure! What can I help you with?',
  },
  {
    id: 'qr-7',
    category: 'business',
    promptEn: 'Does Thursday afternoon work for you?',
    promptJa: '木曜日の午後はご都合いかがですか？',
    sampleReply: 'Yes, Thursday afternoon works great for me.',
  },
  {
    id: 'qr-8',
    category: 'business',
    promptEn: 'Could you send me the update by five?',
    promptJa: '5時までに進捗を送ってもらえますか？',
    sampleReply: 'Got it. I will send it before five.',
  },
  {
    id: 'qr-9',
    category: 'travel',
    promptEn: 'How long are you staying here?',
    promptJa: 'どのくらい滞在される予定ですか？',
    sampleReply: 'I am staying for five days.',
  },
  {
    id: 'qr-10',
    category: 'travel',
    promptEn: 'Is this your first time visiting Japan?',
    promptJa: '日本に来るのは初めてですか？',
    sampleReply: 'Yes, it is! I am really excited.',
  },
  {
    id: 'qr-11',
    category: 'travel',
    promptEn: 'Do you need a bag for that?',
    promptJa: '袋はお付けしますか？',
    sampleReply: 'No, I am okay, thank you.',
  },
  {
    id: 'qr-12',
    category: 'daily',
    promptEn: 'Do you prefer coffee or tea?',
    promptJa: 'コーヒーと紅茶、どちらが好きですか？',
    sampleReply: 'I usually prefer coffee in the morning.',
  },
  {
    id: 'qr-13',
    category: 'freetalk',
    promptEn: 'What are you planning for tonight?',
    promptJa: '今夜は何をする予定ですか？',
    sampleReply: 'I am just going to cook dinner and rest.',
  },
  {
    id: 'qr-14',
    category: 'daily',
    promptEn: 'Can I borrow your charger for a second?',
    promptJa: 'ちょっとだけ充電器を借りてもいい？',
    sampleReply: 'Of course, here you go!',
  },
  {
    id: 'qr-15',
    category: 'business',
    promptEn: 'Thanks for your help on this project!',
    promptJa: 'このプロジェクトを手伝ってくれてありがとう！',
    sampleReply: 'My pleasure! Happy to help anytime.',
  },
  {
    id: 'qr-16',
    category: 'travel',
    promptEn: 'Are you ready to order yet?',
    promptJa: 'ご注文はお決まりですか？',
    sampleReply: 'Could I have one more minute, please?',
  },
  {
    id: 'qr-17',
    category: 'freetalk',
    promptEn: 'What kind of food do you feel like eating?',
    promptJa: '今は何を食べたい気分ですか？',
    sampleReply: 'I really feel like having ramen today.',
  },
  {
    id: 'qr-18',
    category: 'business',
    promptEn: 'Sorry, could you repeat the last part?',
    promptJa: 'すみません、最後の部分をもう一度言えますか？',
    sampleReply: 'Sure! Let me say that a bit slower.',
  },
  {
    id: 'qr-19',
    category: 'daily',
    promptEn: 'It looks like it might rain soon.',
    promptJa: 'もうすぐ雨が降りそうですね。',
    sampleReply: 'Good thing I brought my umbrella!',
  },
  {
    id: 'qr-20',
    category: 'freetalk',
    promptEn: 'How did you learn to speak so clearly?',
    promptJa: 'どうしたらそんなに聞き取りやすく話せるの？',
    sampleReply: 'Thank you! I practice speaking a little every day.',
  },
];

export function pickQuickReactionSet(
  count = 5,
  rng: () => number = Math.random
): QuickReactionPrompt[] {
  const pool = [...QUICK_REACTION_PROMPTS];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, Math.min(count, pool.length));
}

export function findQuickReactionPromptByJa(
  japanese: string
): QuickReactionPrompt | undefined {
  const target = japanese.trim().replace(/\s+/g, ' ');
  if (!target) return undefined;
  return QUICK_REACTION_PROMPTS.find(
    (prompt) => prompt.promptJa.trim().replace(/\s+/g, ' ') === target
  );
}

export type QuickReactionAttempt = {
  promptId: string;
  promptEn: string;
  promptJa: string;
  userResponse: string;
  reactionMs: number;
  sampleReply: string;
};

export type QuickReactionReviewItem = {
  promptEn: string;
  promptJa: string;
  userResponse: string;
  reactionMs: number;
  verdict: 'fast' | 'good' | 'tip';
  betterReply: string;
  commentJa: string;
};

export type QuickReactionSummaryResult = {
  source: 'ai' | 'local';
  avgReactionMs: number | null;
  within3sCount: number;
  summaryJa: string;
  items: QuickReactionReviewItem[];
};

export type EvaluateQuickReactionsParams = {
  attempts: QuickReactionAttempt[];
};

export function buildLocalQuickReactionSummary(
  attempts: QuickReactionAttempt[]
): QuickReactionSummaryResult {
  const stats = computeReactionStats(attempts.map((a) => a.reactionMs));
  const items: QuickReactionReviewItem[] = attempts.map((attempt) => {
    const answered = attempt.userResponse.trim().length > 0;
    const fast = attempt.reactionMs <= 3000;
    const verdict: QuickReactionReviewItem['verdict'] = answered
      ? fast
        ? 'fast'
        : 'good'
      : 'tip';
    const commentJa = !answered
      ? 'まずは短い一言や「Let me think...」だけでも口に出してみましょう。'
      : fast
        ? `${formatReactionSeconds(attempt.reactionMs)}で即答できました！このテンポで十分伝わります。`
        : `内容はOK（${formatReactionSeconds(attempt.reactionMs)}）。次は最初の1語をもっと早めに出してみましょう。`;

    return {
      promptEn: attempt.promptEn,
      promptJa: attempt.promptJa,
      userResponse: attempt.userResponse.trim() || '（音声・テキスト未入力）',
      reactionMs: attempt.reactionMs,
      verdict,
      betterReply: attempt.sampleReply,
      commentJa,
    };
  });

  const summaryJa =
    stats.avgMs !== null
      ? `平均反応 ${formatReactionSeconds(stats.avgMs)}（3秒以内 ${stats.within3sCount}/${attempts.length}問）。${stats.summaryJa ?? ''}`
      : '5問のリアクション練習を完了しました。';

  return {
    source: 'local',
    avgReactionMs: stats.avgMs,
    within3sCount: stats.within3sCount,
    summaryJa,
    items,
  };
}

export const QUICK_REACTION_EVAL_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summaryJa: {
      type: 'STRING',
      description: 'Warm 1-2 sentence Japanese summary highlighting response speed and one next tip.',
    },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          betterReply: { type: 'STRING', description: 'Short natural spoken English reply (1 sentence).' },
          commentJa: { type: 'STRING', description: 'Brief encouraging 1-sentence Japanese tip.' },
        },
        required: ['betterReply', 'commentJa'],
      },
    },
  },
  required: ['summaryJa', 'items'],
} as const;

export function buildQuickReactionEvalSystemInstruction(): string {
  return [
    'You are a friendly English reflex coach reviewing 5 rapid-fire English-to-English reaction attempts by a Japanese learner.',
    'Keep feedback light and encouraging. For each item (in the exact same order), provide:',
    '- betterReply: a short, natural spoken reply they could fire back in under 3 seconds.',
    '- commentJa: 1 concise Japanese sentence praising speed or giving a simple tip.',
    'Write summaryJa in 1-2 warm Japanese sentences. Output clean JSON only.',
  ].join('\n');
}

export function buildQuickReactionEvalJsonInstruction(): string {
  return [
    'Respond ONLY with a single valid JSON object matching this shape (no markdown fences):',
    '{',
    '  "summaryJa": "1〜2文のまとめ",',
    '  "items": [{ "betterReply": "Short natural English reply", "commentJa": "1文の日本語コメント" }]',
    '}',
  ].join('\n');
}

export function buildQuickReactionDigest(attempts: QuickReactionAttempt[]): string {
  return attempts
    .map(
      (a, idx) =>
        `${idx + 1}. Prompt: "${a.promptEn}" | Learner (${formatReactionSeconds(a.reactionMs)}): "${a.userResponse.trim() || '(no answer)'}"`
    )
    .join('\n');
}

export function normalizeQuickReactionSummary(
  raw: unknown,
  attempts: QuickReactionAttempt[],
  source: 'ai' | 'local'
): QuickReactionSummaryResult {
  const fallback = buildLocalQuickReactionSummary(attempts);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  const obj = raw as Record<string, unknown>;
  const rawItems = Array.isArray(obj.items) ? obj.items : [];

  const items: QuickReactionReviewItem[] = fallback.items.map((base, idx) => {
    const rec = rawItems[idx];
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
      return base;
    }
    const r = rec as Record<string, unknown>;
    const betterReply =
      typeof r.betterReply === 'string' && r.betterReply.trim()
        ? r.betterReply.trim()
        : base.betterReply;
    const commentJa =
      typeof r.commentJa === 'string' && r.commentJa.trim()
        ? r.commentJa.trim()
        : base.commentJa;
    return {
      ...base,
      betterReply,
      commentJa,
    };
  });

  const summaryJa =
    typeof obj.summaryJa === 'string' && obj.summaryJa.trim()
      ? obj.summaryJa.trim()
      : fallback.summaryJa;

  return {
    source,
    avgReactionMs: fallback.avgReactionMs,
    within3sCount: fallback.within3sCount,
    summaryJa,
    items,
  };
}

export function createQuickReactionSessionRecord(params: {
  startedAt: number;
  endedAt: number;
  attempts: QuickReactionAttempt[];
}): SessionRecord {
  const messages: ChatMessage[] = params.attempts.map((a, idx) => ({
    id: `qr-msg-${params.endedAt}-${idx + 1}`,
    sender: 'user',
    text: a.userResponse.trim() || '(skipped)',
    timestamp: params.endedAt,
    mode: 'roleplay',
    inputKind: 'audio',
    detectedLanguage: 'en',
  }));

  return {
    id: `qr-${params.endedAt}-${Math.random().toString(36).slice(2, 7)}`,
    scenarioId: `${QUICK_REACTION_PREFIX}5-set`,
    scenarioTitleJa: '英語3秒リアクション（5連発）',
    category: 'freetalk',
    level: 'beginner',
    startedAt: params.startedAt,
    endedAt: Math.max(params.startedAt, params.endedAt),
    messages,
    userTurnCount: params.attempts.length,
    coachHelpCount: 0,
    savedPhraseCount: 0,
  };
}
