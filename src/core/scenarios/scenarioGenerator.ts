import type {
  DifficultyLevel,
  Scenario,
  ScenarioCategory,
  SuggestedResponse,
  WarmupPhrase,
} from '../types';

export type GenerateScenarioParams = {
  promptJa: string;
  level: DifficultyLevel;
  category?: ScenarioCategory;
};

export const CUSTOM_SCENARIO_PRESETS: Array<{ label: string; promptJa: string; level: DifficultyLevel }> = [
  {
    label: '納期調整の相談',
    promptJa: '来週の会議で納期を2日延ばしてほしいと丁寧に伝える',
    level: 'intermediate',
  },
  {
    label: 'エアコン修理の依頼',
    promptJa: '海外ホテルで部屋のエアコンが効かないので修理を頼む',
    level: 'beginner',
  },
  {
    label: '映画・本の雑談',
    promptJa: '最近観た映画やドラマの感想を友達と気楽に話す',
    level: 'beginner',
  },
];

export const SCENARIO_GEN_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    titleJa: { type: 'STRING', description: 'Short natural Japanese scenario title (8-22 chars).' },
    titleEn: { type: 'STRING', description: 'Short natural English scenario title.' },
    category: { type: 'STRING', enum: ['daily', 'travel', 'business', 'freetalk'] },
    estimatedMinutes: { type: 'INTEGER', description: 'Estimated practice time in minutes (3-6).' },
    descriptionJa: { type: 'STRING', description: '1 short encouraging Japanese description sentence.' },
    aiRole: { type: 'STRING', description: 'Short English description of the AI partner role.' },
    aiPersonaPrompt: { type: 'STRING', description: 'Brief English instruction for the AI partner persona.' },
    openingMessageEn: { type: 'STRING', description: 'Friendly opening line from the AI partner in 1-2 short English sentences.' },
    openingMessageJa: { type: 'STRING', description: 'Natural Japanese translation of openingMessageEn.' },
    initialHints: {
      type: 'ARRAY',
      description: '3 concise reply hints the learner can shadow first.',
      items: {
        type: 'OBJECT',
        properties: {
          english: { type: 'STRING' },
          japanese: { type: 'STRING' },
        },
        required: ['english', 'japanese'],
      },
    },
    warmupPhrases: {
      type: 'ARRAY',
      description: '3 essential warmup phrases for this exact scenario.',
      items: {
        type: 'OBJECT',
        properties: {
          english: { type: 'STRING' },
          japanese: { type: 'STRING' },
          tipJa: { type: 'STRING' },
        },
        required: ['english', 'japanese', 'tipJa'],
      },
    },
    missions: {
      type: 'ARRAY',
      description: '3 short, achievable Japanese conversation goals (10-18 chars each).',
      items: { type: 'STRING' },
    },
  },
  required: [
    'titleJa',
    'titleEn',
    'category',
    'estimatedMinutes',
    'descriptionJa',
    'aiRole',
    'aiPersonaPrompt',
    'openingMessageEn',
    'openingMessageJa',
    'initialHints',
    'warmupPhrases',
    'missions',
  ],
} as const;

export function buildScenarioGenSystemInstruction(params: GenerateScenarioParams): string {
  return [
    `You design personalized, beginner-friendly English roleplay scenarios for a Japanese learner.`,
    `User request (Japanese): "${params.promptJa.trim()}"`,
    `Target difficulty: ${params.level}`,
    params.category ? `Preferred category: ${params.category}` : '',
    `Rules:`,
    `1. Create a realistic, immediately useful roleplay matching the exact situation the user described.`,
    `2. Keep openingMessageEn natural, short (1-2 easy spoken sentences), and inviting.`,
    `3. Provide exactly 3 short initialHints (english + japanese) that directly answer openingMessageEn.`,
    `4. Provide exactly 3 practical warmupPhrases (english + japanese + brief Japanese tipJa).`,
    `5. Provide exactly 3 concise Japanese missions (e.g. "状況を伝える", "希望や条件をお願いする", "合意して締めくくる").`,
    `6. Output clean JSON only with no markdown or extra commentary.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildScenarioGenJsonInstruction(): string {
  return [
    'Respond ONLY with a single valid JSON object matching this shape (no markdown fences):',
    '{',
    '  "titleJa": "短い日本語タイトル",',
    '  "titleEn": "Short English Title",',
    '  "category": "daily" | "travel" | "business" | "freetalk",',
    '  "estimatedMinutes": 4,',
    '  "descriptionJa": "1文の練習内容説明",',
    '  "aiRole": "English role description",',
    '  "aiPersonaPrompt": "Short English persona instruction",',
    '  "openingMessageEn": "1-2 short natural spoken English sentences",',
    '  "openingMessageJa": "日本語訳",',
    '  "initialHints": [{ "english": "...", "japanese": "..." }],',
    '  "warmupPhrases": [{ "english": "...", "japanese": "...", "tipJa": "..." }],',
    '  "missions": ["目標1", "目標2", "目標3"]',
    '}',
  ].join('\n');
}

const VALID_CATEGORIES = new Set<ScenarioCategory>(['daily', 'travel', 'business', 'freetalk']);

export function inferCategoryFromPrompt(promptJa: string): ScenarioCategory {
  if (/(会議|仕事|業務|納期|上司|同僚|メール|プレゼン|面接|取引|プロジェクト|ミーティング|報告|顧客|スケジュール)/.test(promptJa)) {
    return 'business';
  }
  if (/(ホテル|空港|旅行|観光|飛行機|入国|チェックイン|タクシー|駅|道|乗り継|部屋|エアコン|パスポート|ツアー|お土産)/.test(promptJa)) {
    return 'travel';
  }
  if (/(映画|ドラマ|音楽|趣味|本|旅行の思い出|雑談|ニュース|休|好き|語|トーク|週末|友達|フリートーク)/.test(promptJa)) {
    return 'freetalk';
  }
  return 'daily';
}

function makeCustomId(prefix: string, now: number): string {
  return `${prefix}-${now}-${Math.random().toString(36).slice(2, 7)}`;
}

export function buildFallbackCustomScenario(
  params: GenerateScenarioParams,
  now = Date.now()
): Scenario {
  const cleaned = params.promptJa.trim() || '日常で使える英語のやり取り';
  const category = params.category ?? inferCategoryFromPrompt(cleaned);
  const titleJa = cleaned.length > 20 ? `${cleaned.slice(0, 20)}…` : cleaned;
  const id = makeCustomId('custom', now);

  if (category === 'business') {
    return {
      id,
      titleJa,
      titleEn: 'Custom Business Scenario',
      category,
      level: params.level,
      estimatedMinutes: 4,
      descriptionJa: `「${cleaned}」を想定した自分専用のビジネス会話練習です。`,
      aiRole: 'Supportive project colleague at work',
      aiPersonaPrompt: `You are a collaborative colleague discussing this workplace topic: ${cleaned}. Keep turns concise (1-2 natural English sentences) and supportive.`,
      openingMessageEn: "Hey, thanks for making time today! What's on your mind regarding our schedule?",
      openingMessageJa: 'お疲れさま、今日は時間をありがとう！スケジュールについて相談したいことは何ですか？',
      initialHints: [
        { english: 'Could we adjust the deadline slightly?', japanese: '納期を少し調整できますか？' },
        { english: 'I wanted to share a quick update with you.', japanese: '簡単な進捗を共有したかったです。' },
        { english: 'Would two extra days work for your team?', japanese: '2日延長しても大丈夫でしょうか？' },
      ],
      warmupPhrases: [
        {
          id: `${id}-w1`,
          english: 'Could I ask a quick favor about the schedule?',
          japanese: 'スケジュールについて少しお願いできますか？',
          tipJa: '「a quick favor」を添えると重くなりすぎず切り出せます。',
        },
        {
          id: `${id}-w2`,
          english: 'Would it be possible to push it back by two days?',
          japanese: '2日後ろにずらすことは可能でしょうか？',
          tipJa: '「push it back」は納期や予定を後ろ倒しするときの定番表現です。',
        },
        {
          id: `${id}-w3`,
          english: 'Thanks for understanding. I will keep you posted.',
          japanese: 'ご理解ありがとうございます。また状況を共有します。',
          tipJa: '「keep you posted」で「適宜連絡します」を自然に伝えられます。',
        },
      ],
      missions: ['相談したい用件を切り出す', '理由や希望の条件を伝える', '次の予定を確認して締める'],
      isCustom: true,
      createdAt: now,
    };
  }

  if (category === 'travel') {
    return {
      id,
      titleJa,
      titleEn: 'Custom Travel Scenario',
      category,
      level: params.level,
      estimatedMinutes: 4,
      descriptionJa: `「${cleaned}」を想定した自分専用の旅行英会話練習です。`,
      aiRole: 'Friendly hotel front desk / travel staff member',
      aiPersonaPrompt: `You are helpful travel or hotel staff assisting a Japanese traveler with: ${cleaned}. Keep replies short, warm, and clear.`,
      openingMessageEn: 'Hello! How can I help you today? Is everything okay with your room or trip?',
      openingMessageJa: 'こんにちは！本日はどのようなご用件でしょうか？お部屋やご旅行は問題ありませんか？',
      initialHints: [
        { english: 'Excuse me, I have a small issue.', japanese: 'すみません、少し困っていることがあります。' },
        { english: 'Could someone come and check it?', japanese: '誰か見に来てもらえますか？' },
        { english: 'Thank you so much for your help!', japanese: 'ご対応ありがとうございます！' },
      ],
      warmupPhrases: [
        {
          id: `${id}-w1`,
          english: "Excuse me, something isn't working properly.",
          japanese: 'すみません、うまく動かないものがあります。',
          tipJa: '具体的な単語が浮かばなくても「isn’t working」で十分伝わります。',
        },
        {
          id: `${id}-w2`,
          english: 'Could you send someone to take a look?',
          japanese: '誰か見に来てもらえますか？',
          tipJa: '「take a look」は確認・点検をお願いする自然な言い方です。',
        },
        {
          id: `${id}-w3`,
          english: 'How long will it take?',
          japanese: 'どのくらい時間がかかりますか？',
          tipJa: '待ち時間や所要時間を聞く万能フレーズです。',
        },
      ],
      missions: ['困っている状況を伝える', '対応や確認をお願いする', '時間確認とお礼で締める'],
      isCustom: true,
      createdAt: now,
    };
  }

  if (category === 'freetalk') {
    return {
      id,
      titleJa,
      titleEn: 'Custom Free Talk',
      category,
      level: params.level,
      estimatedMinutes: 4,
      descriptionJa: `「${cleaned}」をテーマにした自分専用のフリートーク練習です。`,
      aiRole: 'Curious, friendly conversation partner',
      aiPersonaPrompt: `You are a warm friend chatting casually about: ${cleaned}. Ask easy follow-up questions in 1-2 short natural sentences.`,
      openingMessageEn: "Hey! I'd love to hear what you've been enjoying lately. What caught your interest?",
      openingMessageJa: 'こんにちは！最近楽しんでいること、ぜひ聞きたいです。何が気になっていますか？',
      initialHints: [
        { english: 'I recently watched something really good.', japanese: '最近とてもいい作品を観ました。' },
        { english: 'The story and atmosphere were amazing.', japanese: 'ストーリーと雰囲気が最高でした。' },
        { english: 'Have you seen anything interesting lately?', japanese: '最近何か面白いものを観ましたか？' },
      ],
      warmupPhrases: [
        {
          id: `${id}-w1`,
          english: 'I have been really into this lately.',
          japanese: '最近これにハマっています。',
          tipJa: '「be into 〜」で趣味やマイブームを自然に言えます。',
        },
        {
          id: `${id}-w2`,
          english: 'What I liked most was the atmosphere.',
          japanese: '一番好きだったのは雰囲気です。',
          tipJa: '感想の理由を1つ添えるだけで会話がぐっと広がります。',
        },
        {
          id: `${id}-w3`,
          english: 'How about you? What do you recommend?',
          japanese: 'あなたはどうですか？おすすめはありますか？',
          tipJa: '質問を返すと自然なキャッチボールが続きます。',
        },
      ],
      missions: ['好きな話題を紹介する', '感想や理由を1つ伝える', '相手にも質問して広げる'],
      isCustom: true,
      createdAt: now,
    };
  }

  return {
    id,
    titleJa,
    titleEn: 'Custom Daily Scenario',
    category: 'daily',
    level: params.level,
    estimatedMinutes: 4,
    descriptionJa: `「${cleaned}」を想定した自分専用の日常英会話練習です。`,
    aiRole: 'Friendly conversation partner',
    aiPersonaPrompt: `You are a warm, patient partner roleplaying this daily situation: ${cleaned}. Keep turns short and encouraging.`,
    openingMessageEn: 'Hi there! How can I help you today?',
    openingMessageJa: 'こんにちは！今日はどのようなご用件ですか？',
    initialHints: [
      { english: 'Excuse me, could you help me with something?', japanese: 'すみません、少し手伝っていただけますか？' },
      { english: 'I would like to ask about this.', japanese: 'これについてお聞きしたいです。' },
      { english: 'Thank you, that really helps!', japanese: 'ありがとうございます、助かります！' },
    ],
    warmupPhrases: [
      {
        id: `${id}-w1`,
        english: 'Excuse me, do you have a minute?',
        japanese: 'すみません、今少しよろしいですか？',
        tipJa: '話しかけるときの丁寧で使いやすい一言です。',
      },
      {
        id: `${id}-w2`,
        english: 'Could you explain that one more time?',
        japanese: 'もう一度説明していただけますか？',
        tipJa: '聞き取れなかったときも焦らずこれだけでOKです。',
      },
      {
        id: `${id}-w3`,
        english: 'Got it, thank you so much!',
        japanese: '分かりました、ありがとうございます！',
        tipJa: '会話の終わりに気持ちよく締めくくれる表現です。',
      },
    ],
    missions: ['用件をひとことで伝える', '希望や質問を1つ返す', 'お礼を伝えて締めくくる'],
    isCustom: true,
    createdAt: now,
  };
}

function asNonEmptyString(val: unknown, fallback: string): string {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;
}

export function normalizeGeneratedScenario(
  raw: unknown,
  params: GenerateScenarioParams,
  now = Date.now()
): Scenario {
  const fallback = buildFallbackCustomScenario(params, now);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }

  const obj = raw as Record<string, unknown>;
  const id = makeCustomId('custom', now);
  const category: ScenarioCategory =
    typeof obj.category === 'string' && VALID_CATEGORIES.has(obj.category as ScenarioCategory)
      ? (obj.category as ScenarioCategory)
      : fallback.category;

  const estimatedMinutesRaw =
    typeof obj.estimatedMinutes === 'number' && Number.isFinite(obj.estimatedMinutes)
      ? Math.round(obj.estimatedMinutes)
      : 4;
  const estimatedMinutes = Math.min(10, Math.max(2, estimatedMinutesRaw));

  const parsedHints: SuggestedResponse[] = Array.isArray(obj.initialHints)
    ? obj.initialHints
        .filter((h): h is Record<string, unknown> => Boolean(h) && typeof h === 'object')
        .map((h) => ({
          english: typeof h.english === 'string' ? h.english.trim() : '',
          japanese: typeof h.japanese === 'string' ? h.japanese.trim() : '',
        }))
        .filter((h) => h.english.length > 0 && h.japanese.length > 0)
        .slice(0, 3)
    : [];

  const parsedWarmups: WarmupPhrase[] = Array.isArray(obj.warmupPhrases)
    ? obj.warmupPhrases
        .filter((w): w is Record<string, unknown> => Boolean(w) && typeof w === 'object')
        .map((w, idx) => ({
          id: `${id}-w${idx + 1}`,
          english: typeof w.english === 'string' ? w.english.trim() : '',
          japanese: typeof w.japanese === 'string' ? w.japanese.trim() : '',
          tipJa:
            typeof w.tipJa === 'string' && w.tipJa.trim()
              ? w.tipJa.trim()
              : 'お手本を聞いて、声に出して真似してみましょう。',
        }))
        .filter((w) => w.english.length > 0 && w.japanese.length > 0)
        .slice(0, 3)
    : [];

  const parsedMissions: string[] = Array.isArray(obj.missions)
    ? obj.missions
        .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        .map((m) => m.trim())
        .slice(0, 3)
    : [];

  return {
    id,
    titleJa: asNonEmptyString(obj.titleJa, fallback.titleJa),
    titleEn: asNonEmptyString(obj.titleEn, fallback.titleEn),
    category,
    level: params.level,
    estimatedMinutes,
    descriptionJa: asNonEmptyString(obj.descriptionJa, fallback.descriptionJa),
    aiRole: asNonEmptyString(obj.aiRole, fallback.aiRole),
    aiPersonaPrompt: asNonEmptyString(obj.aiPersonaPrompt, fallback.aiPersonaPrompt),
    openingMessageEn: asNonEmptyString(obj.openingMessageEn, fallback.openingMessageEn),
    openingMessageJa: asNonEmptyString(obj.openingMessageJa, fallback.openingMessageJa),
    initialHints: parsedHints.length >= 2 ? parsedHints : fallback.initialHints,
    warmupPhrases: parsedWarmups.length >= 2 ? parsedWarmups : fallback.warmupPhrases,
    missions: parsedMissions.length >= 2 ? parsedMissions : fallback.missions,
    isCustom: true,
    createdAt: now,
  };
}
