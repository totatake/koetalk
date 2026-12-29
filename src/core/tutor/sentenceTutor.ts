export type SentenceTutorTarget = {
  english: string;
  japanese?: string;
  contextJa?: string;
  tipJa?: string;
  userUtterance?: string;
  scenarioId?: string;
  scenarioTitleJa?: string;
};

export type SentenceChunk = {
  phrase: string;
  meaningJa: string;
};

export type SentenceExplanation = {
  source: 'ai' | 'local';
  summaryJa: string;
  chunks: SentenceChunk[];
  grammarPointsJa: string[];
  nuanceJa: string;
  casualAlternative?: {
    english: string;
    noteJa: string;
  };
};

export type TutorQaHistoryEntry = {
  question: string;
  answerJa: string;
};

export type SentenceQuestionAnswer = {
  source: 'ai' | 'local';
  answerJa: string;
  suggestedExpression?: {
    english: string;
    japanese: string;
    noteJa: string;
  };
};

export type ExplainSentenceParams = {
  target: SentenceTutorTarget;
};

export type AskSentenceQuestionParams = {
  target: SentenceTutorTarget;
  question: string;
  history?: TutorQaHistoryEntry[];
};

export const TUTOR_QUICK_QUESTIONS = [
  'もっと簡単に言うと？',
  '丁寧さの度合いは？',
  '別の単語に入れ替えた応用例は？',
  'なぜこの文法・語順になるの？',
] as const;

export function buildTutorCacheKey(target: SentenceTutorTarget): string {
  return target.english.trim().toLowerCase().replace(/\s+/g, ' ');
}

type PatternRule = {
  test: RegExp;
  summaryJa: string;
  grammarPointJa: string;
  nuanceJa: string;
  casualBuilder?: (english: string) => { english: string; noteJa: string } | undefined;
};

const PATTERN_RULES: PatternRule[] = [
  {
    test: /\b(?:could|may)\s+i\b/i,
    summaryJa: '相手にお願いしたり許可を求めたりする丁寧な定番パターンです。',
    grammarPointJa: '「Could I + 動詞の原形 ...?」は Can I より角が立たない丁寧な依頼・注文の形です。',
    nuanceJa: '店員さん・初対面の相手・職場のどちらでも安心して使えます。',
    casualBuilder: (english) => ({
      english: english.replace(/\b(?:Could|May)\s+I\b/i, 'Can I'),
      noteJa: '友達やカジュアルなお店なら Can I にすると親しみやすい響きになります。',
    }),
  },
  {
    test: /\bcan\s+i\b/i,
    summaryJa: '気軽に「〜してもいいですか？／〜をもらえますか？」と伝える形です。',
    grammarPointJa: '「Can I + 動詞の原形 ...?」の語順で、疑問詞がいらないシンプルな許可・依頼文です。',
    nuanceJa: '日常会話やカフェでよく使われます。より丁寧にしたい時は Could I に変えます。',
    casualBuilder: (english) => ({
      english: english.replace(/\bCan\s+I\b/i, 'Could I'),
      noteJa: '少し丁寧さを上げたいときは Could I に言い換えると印象が柔らかくなります。',
    }),
  },
  {
    test: /\bwould\s+you\s+mind\b/i,
    summaryJa: '相手への気遣いを強く込めた、とても丁寧なお尋ね表現です。',
    grammarPointJa: '「Would you mind + 動詞ing / if ...?」は直訳すると「〜しても気にされますか？」という意味になります。',
    nuanceJa: 'OK と答えるときは「Yes」ではなく「No, not at all.」と返すのがポイントです。',
  },
  {
    test: /\bwould\s+you\s+like\b/i,
    summaryJa: '相手に「〜はいかがですか？／〜したいですか？」と丁寧に尋ねる表現です。',
    grammarPointJa: '「Would you like + 名詞 / to 動詞?」は Do you want ...? よりずっと丁寧な勧め方です。',
    nuanceJa: '接客・ビジネス・ホスト役など幅広い場面でそのまま使えます。',
    casualBuilder: (english) => ({
      english: english.replace(/\bWould\s+you\s+like\b/i, 'Do you want'),
      noteJa: '親しい間柄なら Do you want にするとグッと砕けた言い方になります。',
    }),
  },
  {
    test: /\b(?:i'd|i\s+would)\s+like\b/i,
    summaryJa: '自分の希望や注文を上品に伝える定番表現です。',
    grammarPointJa: '「I\'d like + 名詞 / to 動詞」は I want の丁寧版で、名詞でも動詞でも後ろに続けられます。',
    nuanceJa: 'レストランやお店での注文・ビジネスでの希望表明にぴったりです。',
    casualBuilder: (english) => ({
      english: english.replace(/\b(?:I'd|I\s+would)\s+like\b/i, 'I want'),
      noteJa: '親しい友達との会話では I want や I\'ll have のように短くしても自然です。',
    }),
  },
  {
    test: /\bi'm\s+looking\s+for\b|\bi\s+am\s+looking\s+for\b/i,
    summaryJa: '「今〜を探しています」と伝える、買い物や道案内の万能フレーズです。',
    grammarPointJa: '現在進行形「be + looking for + 名詞」にすることで「今まさに探している」状況が伝わります。',
    nuanceJa: '探している名詞を入れ替えるだけで、お店・駅・情報などどこでも応用できます。',
  },
  {
    test: /\b(?:how|what)\s+about\b/i,
    summaryJa: '相手に提案したり、意見・様子を聞き返したりする表現です。',
    grammarPointJa: '「How about + 名詞 / 動詞ing?」は文全体を作らなくても気軽に提案できる便利な形です。',
    nuanceJa: '会話のキャッチボールで「〜はどう？」と返すときにとても重宝します。',
  },
  {
    test: /\bwhy\s+don't\s+we\b|\blet's\b/i,
    summaryJa: '相手を誘ったり、一緒にやることを提案したりする前向きな表現です。',
    grammarPointJa: '「Let\'s / Why don\'t we + 動詞の原形」で「一緒に〜しよう／しませんか？」になります。',
    nuanceJa: 'Why don\'t we の方が少し相手の意向をうかがう柔らかい響きになります。',
  },
  {
    test: /\b(?:could|would)\s+you\b/i,
    summaryJa: '相手に何かをしてもらうよう丁寧にお願いする表現です。',
    grammarPointJa: '「Could you / Would you + 動詞の原形 ...?」の語順で、最後に please を添えるとさらに丁寧です。',
    nuanceJa: '職場や外出先でお願いをするときに最もよく使われる安全な型です。',
  },
  {
    test: /\b(?:do\s+you\s+have|is\s+there)\b/i,
    summaryJa: '物やサービスの有無を尋ねるときに使う基本の疑問文です。',
    grammarPointJa: '「Do you have + 名詞?」は店や相手に「置いてありますか」、Is there は場所に「ありますか」を表します。',
    nuanceJa: '短い語を当てはめるだけで旅行・日常の多くの確認がこなせます。',
  },
  {
    test: /\b(?:i'm\s+afraid|i\s+am\s+afraid|sorry)\b/i,
    summaryJa: '断りや残念な内容・遅れを柔らかく切り出すクッション表現です。',
    grammarPointJa: '文頭に置くことで、後ろに続く本題（否定や依頼）の印象を和らげる役割をします。',
    nuanceJa: 'I\'m afraid は「残念ながら」、Sorry はより身近で謝意を含んだ切り出しです。',
  },
  {
    test: /\b(?:going\s+to|gonna|plan\s+to)\b/i,
    summaryJa: 'これからする予定や意図を伝える表現です。',
    grammarPointJa: '「be going to + 動詞の原形」はすでに決まっている予定や見込みを表します。',
    nuanceJa: '会話では going to が速く発音されて gonna に聞こえることがあります。',
  },
  {
    test: /\bfeel\s+like\b/i,
    summaryJa: '「〜したい気分」「〜な感じ」と気持ちや体調を伝える表現です。',
    grammarPointJa: '「feel like + 名詞 / 動詞ing」の形をとり、後ろに動詞を置くときは ing 形にします。',
    nuanceJa: 'I want to より柔らかく、その場の気分を伝えるのにぴったりです。',
  },
  {
    test: /\b(?:have|has)\s+(?:been|[a-z]+ed|seen|had|got|gone|done|made|taken|heard)\b/i,
    summaryJa: '過去から今につながる経験や状況を伝える現在完了の表現です。',
    grammarPointJa: '「have / has + 過去分詞」を使うと、過去単発の出来事ではなく「今の状態・経験」に焦点が当たります。',
    nuanceJa: '「最近〜した？」「これまで〜したことがある」といった雑談でもよく登場します。',
  },
  {
    test: /\b(?:should|might|may)\b/i,
    summaryJa: '推量や軽いアドバイスを柔らかく伝える助動詞を含む表現です。',
    grammarPointJa: '助動詞（should / might / may）の直後は必ず動詞の原形が続きます。',
    nuanceJa: '断定を避けて「〜かも」「〜した方がよさそう」と自然な温度感で話せます。',
  },
];

const CHUNK_GLOSS_TABLE: Array<{ pattern: RegExp; gloss: string }> = [
  { pattern: /^could i\b/i, gloss: '〜してもよいですか／もらえますか' },
  { pattern: /^may i\b/i, gloss: '（丁寧に）〜してもよいですか' },
  { pattern: /^can i\b/i, gloss: '〜できますか／もらえますか' },
  { pattern: /^could you\b/i, gloss: '〜していただけますか' },
  { pattern: /^would you like\b/i, gloss: '〜はいかがですか' },
  { pattern: /^would you mind\b/i, gloss: '〜していただいても構いませんか' },
  { pattern: /^would you\b/i, gloss: '〜してもらえますか' },
  { pattern: /^i'd like\b|^i would like\b/i, gloss: '〜をお願いします／したいです' },
  { pattern: /^i'm looking for\b|^i am looking for\b/i, gloss: '〜を探しています' },
  { pattern: /^do you have\b/i, gloss: '〜はありますか' },
  { pattern: /^is there\b/i, gloss: '（そこに）〜はありますか' },
  { pattern: /^how about\b|^what about\b/i, gloss: '〜はどうですか' },
  { pattern: /^why don't we\b/i, gloss: '一緒に〜しませんか' },
  { pattern: /^i'm afraid\b|^i am afraid\b/i, gloss: '残念ながら' },
  { pattern: /^sorry\b/i, gloss: 'すみません／ごめん' },
  { pattern: /^excuse me\b/i, gloss: 'すみません（呼びかけ）' },
  { pattern: /^for here\b/i, gloss: '店内で' },
  { pattern: /^to go\b/i, gloss: 'お持ち帰りで' },
  { pattern: /^please\b/i, gloss: 'お願いします（丁寧さの添え言葉）' },
  { pattern: /^thank you\b|^thanks\b/i, gloss: 'ありがとうございます' },
  { pattern: /^a bit\b|^a little\b/i, gloss: '少しだけ' },
  { pattern: /^right now\b/i, gloss: '今すぐ' },
  { pattern: /^next time\b/i, gloss: '今度・次回は' },
  { pattern: /^let me\b/i, gloss: '私に〜させてください' },
  { pattern: /^switch to\b/i, gloss: '〜に変更する' },
  { pattern: /^by the way\b/i, gloss: 'ところで' },
  { pattern: /^no worries\b/i, gloss: '気にしないで大丈夫ですよ' },
  { pattern: /^got it\b/i, gloss: 'わかりました・了解です' },
  { pattern: /^sounds good\b/i, gloss: 'いいですね' },
];

function lookupChunkGloss(phrase: string): string | null {
  const cleaned = phrase.replace(/[,.!?]+$/g, '').trim();
  for (const entry of CHUNK_GLOSS_TABLE) {
    if (entry.pattern.test(cleaned)) {
      return entry.gloss;
    }
  }
  return null;
}

function splitSentenceIntoChunks(english: string): SentenceChunk[] {
  const normalized = english.trim().replace(/\s+/g, ' ');
  if (!normalized) return [];

  // Split first on clear punctuation boundaries, preserving words cleanly.
  const segments = normalized
    .split(/(?<=[,;:.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const rawChunks: string[] = [];
  for (const seg of segments) {
    const words = seg.split(' ');
    if (words.length <= 4) {
      rawChunks.push(seg);
      continue;
    }
    const starterMatch = seg.match(
      /^(Could I|May I|Can I|Could you|Would you like|Would you mind|Would you|I'd like|I would like|I'm looking for|I am looking for|Do you have|Is there|How about|What about|Why don't we|I'm afraid|Let me)\s+(.+)$/i
    );
    if (starterMatch) {
      rawChunks.push(starterMatch[1]);
      const restWords = starterMatch[2].split(' ');
      if (restWords.length <= 4) {
        rawChunks.push(starterMatch[2]);
      } else {
        const mid = Math.ceil(restWords.length / 2);
        rawChunks.push(restWords.slice(0, mid).join(' '));
        rawChunks.push(restWords.slice(mid).join(' '));
      }
    } else {
      const size = Math.ceil(words.length / Math.min(4, Math.ceil(words.length / 3)));
      for (let i = 0; i < words.length; i += size) {
        rawChunks.push(words.slice(i, i + size).join(' '));
      }
    }
  }

  return rawChunks.slice(0, 4).map((phrase, idx) => {
    const matched = lookupChunkGloss(phrase);
    if (matched) {
      return { phrase, meaningJa: matched };
    }
    return {
      phrase,
      meaningJa:
        idx === 0
          ? '文の出だし（話題・意図）'
          : idx === rawChunks.length - 1
            ? '伝えたい内容・締めくくり'
            : '中心になる意味のかたまり',
    };
  });
}

export function buildLocalSentenceExplanation(target: SentenceTutorTarget): SentenceExplanation {
  const english = target.english.trim();
  const matched = PATTERN_RULES.find((rule) => rule.test.test(english));
  const chunks = splitSentenceIntoChunks(english);

  const summaryJa = matched
    ? matched.summaryJa
    : target.japanese?.trim()
      ? `「${target.japanese.trim()}」をそのまま英語で伝える実用的なひとまとまりです。`
      : '会話の中でそのまま固まりで覚えて使える自然な英語表現です。';

  const grammarPointsJa: string[] = [];
  if (matched) {
    grammarPointsJa.push(matched.grammarPointJa);
  } else {
    grammarPointsJa.push(
      'まず先頭の 2〜3 語を「決まり文句の塊」として覚え、後ろの語だけ入れ替えて使うと応用しやすくなります。'
    );
  }
  if (target.tipJa?.trim()) {
    grammarPointsJa.push(target.tipJa.trim());
  }

  const nuanceParts: string[] = [];
  if (matched) {
    nuanceParts.push(matched.nuanceJa);
  } else if (target.contextJa?.trim()) {
    nuanceParts.push(`${target.contextJa.trim()}でそのまま声に出して使いやすい表現です。`);
  }
  nuanceParts.push(
    '（デモ／オフライン簡易解説です。AIプロバイダ接続時は文脈に合わせた詳しい文法解説と自由質問が利用できます。）'
  );

  const casual = matched?.casualBuilder?.(english);
  const casualAlternative =
    casual && casual.english.trim().toLowerCase() !== english.toLowerCase()
      ? casual
      : undefined;

  return {
    source: 'local',
    summaryJa,
    chunks,
    grammarPointsJa,
    nuanceJa: nuanceParts.join(' '),
    casualAlternative,
  };
}

export function buildLocalSentenceQuestionAnswer(
  params: AskSentenceQuestionParams
): SentenceQuestionAnswer {
  const question = params.question.trim();
  const english = params.target.english.trim();
  const tip = params.target.tipJa?.trim();
  const matched = PATTERN_RULES.find((rule) => rule.test.test(english));
  const casual = matched?.casualBuilder?.(english);
  const hasDifferentAlt =
    Boolean(casual && casual.english.trim().toLowerCase() !== english.toLowerCase());

  if (/簡単|短|やさし/.test(question)) {
    return {
      source: 'local',
      answerJa: hasDifferentAlt
        ? `もっと短く言うなら「${casual!.english}」が身近で使いやすいです。${casual!.noteJa}（AI接続時は場面に応じた別の短縮例も提案できます。）`
        : `まずは「${english}」のうち一番伝えたいキーワードだけでも十分通じます。全文を一気に言おうとせず、先頭のかたまりで区切ってみてください。（AI接続時はより自然な短縮版を個別提案できます。）`,
      suggestedExpression: hasDifferentAlt
        ? {
            english: casual!.english,
            japanese: params.target.japanese?.trim() || 'より気軽な言い換え',
            noteJa: casual!.noteJa,
          }
        : undefined,
    };
  }

  if (/丁寧|カジュアル|失礼|フォーマル|ニュアンス/.test(question)) {
    const nuance = matched
      ? matched.nuanceJa
      : '日常の会話・接客のどちらでも失礼になりにくい標準的なトーンです。';
    return {
      source: 'local',
      answerJa: `${nuance}${tip ? ` 補足: ${tip}` : ''}（AI接続時は相手との関係性に合わせた細かい温度感まで比較できます。）`,
      suggestedExpression: hasDifferentAlt
        ? {
            english: casual!.english,
            japanese: params.target.japanese?.trim() || 'トーン違いの例',
            noteJa: casual!.noteJa,
          }
        : undefined,
    };
  }

  if (/応用|別|入れ替|言い換/.test(question)) {
    return {
      source: 'local',
      answerJa: `「${english}」の後ろの名詞や動詞の部分を、自分がよく使う単語に入れ替えて 2〜3 回声に出すと一気に応用しやすくなります。${tip ? ` ${tip}` : ''}（AI接続時はあなたの場面に合った具体的な例文を自動作成できます。）`,
    };
  }

  if (/文法|語順|なぜ|理由|どうして/.test(question)) {
    const grammar = matched
      ? matched.grammarPointJa
      : '英語は「結論・意図の枠」を先に置き、そのあとに詳細を付け足す語順になっています。';
    return {
      source: 'local',
      answerJa: `${grammar}${tip ? ` ポイント: ${tip}` : ''}（AI接続時は特定の単語や前置詞ごとの質問にも個別に答えられます。）`,
    };
  }

  return {
    source: 'local',
    answerJa: `「${english}」についての質問を受け取りました。現在はローカル簡易モードのため、定型パターンのみの案内となります。設定画面で Gemini・OpenAI・Claude などの AI を接続すると、「${question}」のような自由な質問にも文脈付きで詳しく回答できます。`,
  };
}

export const SENTENCE_EXPLANATION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summaryJa: {
      type: 'STRING',
      description: 'Friendly 1-2 sentence Japanese overview of what this expression means and does.',
    },
    chunks: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          phrase: { type: 'STRING', description: 'Short chunk copied from the English sentence.' },
          meaningJa: { type: 'STRING', description: 'Short Japanese meaning or role of that chunk.' },
        },
        required: ['phrase', 'meaningJa'],
      },
    },
    grammarPointsJa: {
      type: 'ARRAY',
      items: {
        type: 'STRING',
        description: 'Plain-Japanese grammar/word-order tip (1 sentence, beginner-friendly).',
      },
    },
    nuanceJa: {
      type: 'STRING',
      description: 'Politeness level, tone, and when to use or avoid it (1-2 Japanese sentences).',
    },
    casualAlternativeEnglish: {
      type: 'STRING',
      description: 'Optional shorter/casual or slightly softer English alternative. Empty string if none.',
    },
    casualAlternativeNoteJa: {
      type: 'STRING',
      description: 'Brief Japanese note explaining the alternative. Empty string if none.',
    },
  },
  required: [
    'summaryJa',
    'chunks',
    'grammarPointsJa',
    'nuanceJa',
    'casualAlternativeEnglish',
    'casualAlternativeNoteJa',
  ],
} as const;

export const SENTENCE_QA_SCHEMA = {
  type: 'OBJECT',
  properties: {
    answerJa: {
      type: 'STRING',
      description: 'Clear, friendly, concise Japanese answer grounded in the target sentence and context (2-4 sentences).',
    },
    suggestedEnglish: {
      type: 'STRING',
      description: 'Optional example English expression directly helpful for the question. Empty string if none.',
    },
    suggestedJapanese: {
      type: 'STRING',
      description: 'Japanese meaning of suggestedEnglish. Empty string if none.',
    },
    suggestedNoteJa: {
      type: 'STRING',
      description: 'Short nuance note for suggestedEnglish. Empty string if none.',
    },
  },
  required: ['answerJa', 'suggestedEnglish', 'suggestedJapanese', 'suggestedNoteJa'],
} as const;

export function buildExplainSentenceSystemInstruction(): string {
  return [
    'You are a warm, clear English tutor helping a Japanese beginner/lower-intermediate learner deeply understand one spoken English expression.',
    'Explain clearly in plain Japanese without intimidating jargon:',
    '- summaryJa: 1-2 sentences capturing the core meaning and practical use.',
    '- chunks: split the English sentence into 2-4 natural chunks with concise Japanese meanings.',
    '- grammarPointsJa: 1-3 short, actionable grammar/word-order notes (focus on why the pattern works).',
    '- nuanceJa: politeness level, tone, and usage tips in 1-2 Japanese sentences.',
    '- casualAlternativeEnglish / casualAlternativeNoteJa: provide one genuinely useful alternative (or empty strings if already ultra-simple).',
    'Output clean JSON only.',
  ].join('\n');
}

export function buildExplainSentenceJsonInstruction(): string {
  return [
    'Respond ONLY with a single valid JSON object matching this shape (no markdown fences):',
    '{',
    '  "summaryJa": "全体の意味と使い方の要約",',
    '  "chunks": [{ "phrase": "English chunk", "meaningJa": "日本語の意味" }],',
    '  "grammarPointsJa": ["文法・語順のポイント"],',
    '  "nuanceJa": "丁寧度・ニュアンスの解説",',
    '  "casualAlternativeEnglish": "Short alternative or empty string",',
    '  "casualAlternativeNoteJa": "言い換えメモ or empty string"',
    '}',
  ].join('\n');
}

export function buildExplainSentenceUserPrompt(target: SentenceTutorTarget): string {
  const lines = [`Target English: ${target.english.trim()}`];
  if (target.japanese?.trim()) lines.push(`Japanese meaning: ${target.japanese.trim()}`);
  if (target.scenarioTitleJa?.trim()) lines.push(`Scenario: ${target.scenarioTitleJa.trim()}`);
  if (target.contextJa?.trim()) lines.push(`Context: ${target.contextJa.trim()}`);
  if (target.tipJa?.trim()) lines.push(`Existing tip: ${target.tipJa.trim()}`);
  if (target.userUtterance?.trim()) lines.push(`Learner utterance: ${target.userUtterance.trim()}`);
  return lines.join('\n');
}

export function buildAskSentenceSystemInstruction(): string {
  return [
    'You are a friendly, precise English tutor answering a learner\'s follow-up question about one specific English expression.',
    'Stay focused on the target expression and context. Answer concisely in warm, beginner-friendly Japanese (2-4 sentences).',
    'If a concrete alternative or example expression helps answer the question, include it in suggestedEnglish / suggestedJapanese / suggestedNoteJa (otherwise use empty strings).',
    'Output clean JSON only.',
  ].join('\n');
}

export function buildAskSentenceJsonInstruction(): string {
  return [
    'Respond ONLY with a single valid JSON object matching this shape (no markdown fences):',
    '{',
    '  "answerJa": "質問への分かりやすい日本語回答",',
    '  "suggestedEnglish": "Example English expression or empty string",',
    '  "suggestedJapanese": "日本語訳 or empty string",',
    '  "suggestedNoteJa": "使い分けメモ or empty string"',
    '}',
  ].join('\n');
}

export function buildAskSentenceUserPrompt(params: AskSentenceQuestionParams): string {
  const lines = [buildExplainSentenceUserPrompt(params.target)];
  const recent = (params.history ?? []).slice(-4);
  if (recent.length > 0) {
    lines.push('Recent Q&A:');
    for (const item of recent) {
      lines.push(`Q: ${item.question}`);
      lines.push(`A: ${item.answerJa}`);
    }
  }
  lines.push(`Current question: ${params.question.trim()}`);
  return lines.join('\n');
}

export function normalizeSentenceExplanation(
  raw: unknown,
  target: SentenceTutorTarget,
  source: 'ai' | 'local'
): SentenceExplanation {
  const fallback = buildLocalSentenceExplanation(target);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  const obj = raw as Record<string, unknown>;

  const summaryJa =
    typeof obj.summaryJa === 'string' && obj.summaryJa.trim()
      ? obj.summaryJa.trim()
      : fallback.summaryJa;

  const rawChunks = Array.isArray(obj.chunks) ? obj.chunks : [];
  const chunks: SentenceChunk[] = rawChunks
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const rec = item as Record<string, unknown>;
      const phrase = typeof rec.phrase === 'string' ? rec.phrase.trim() : '';
      const meaningJa = typeof rec.meaningJa === 'string' ? rec.meaningJa.trim() : '';
      if (!phrase || !meaningJa) return null;
      return { phrase, meaningJa };
    })
    .filter((c): c is SentenceChunk => c !== null)
    .slice(0, 6);

  const rawGrammar = Array.isArray(obj.grammarPointsJa) ? obj.grammarPointsJa : [];
  const grammarPointsJa = rawGrammar
    .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
    .map((g) => g.trim())
    .slice(0, 4);

  const nuanceJa =
    typeof obj.nuanceJa === 'string' && obj.nuanceJa.trim()
      ? obj.nuanceJa.trim()
      : fallback.nuanceJa;

  const altEn =
    typeof obj.casualAlternativeEnglish === 'string'
      ? obj.casualAlternativeEnglish.trim()
      : '';
  const altNote =
    typeof obj.casualAlternativeNoteJa === 'string'
      ? obj.casualAlternativeNoteJa.trim()
      : '';

  const casualAlternative = altEn
    ? { english: altEn, noteJa: altNote || '状況に応じて使える言い換え例です。' }
    : fallback.casualAlternative && source === 'local'
      ? fallback.casualAlternative
      : undefined;

  return {
    source,
    summaryJa,
    chunks: chunks.length > 0 ? chunks : fallback.chunks,
    grammarPointsJa: grammarPointsJa.length > 0 ? grammarPointsJa : fallback.grammarPointsJa,
    nuanceJa,
    casualAlternative,
  };
}

export function normalizeSentenceQuestionAnswer(
  raw: unknown,
  params: AskSentenceQuestionParams,
  source: 'ai' | 'local'
): SentenceQuestionAnswer {
  const fallback = buildLocalSentenceQuestionAnswer(params);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  const obj = raw as Record<string, unknown>;
  const answerJa =
    typeof obj.answerJa === 'string' && obj.answerJa.trim()
      ? obj.answerJa.trim()
      : fallback.answerJa;

  const suggestedEn =
    typeof obj.suggestedEnglish === 'string' ? obj.suggestedEnglish.trim() : '';
  const suggestedJa =
    typeof obj.suggestedJapanese === 'string' ? obj.suggestedJapanese.trim() : '';
  const suggestedNote =
    typeof obj.suggestedNoteJa === 'string' ? obj.suggestedNoteJa.trim() : '';

  const suggestedExpression = suggestedEn
    ? {
        english: suggestedEn,
        japanese: suggestedJa || params.target.japanese?.trim() || '関連する表現例',
        noteJa: suggestedNote || '質問に関連してそのまま使える表現です。',
      }
    : undefined;

  return {
    source,
    answerJa,
    suggestedExpression,
  };
}
