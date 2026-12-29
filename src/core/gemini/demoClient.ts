import type {
  GeminiTurnResponse,
  PronunciationEvalResponse,
  PronunciationFeedback,
  Scenario,
  SuggestedResponse,
} from '../types';
import {
  buildLocalSentenceExplanation,
  buildLocalSentenceQuestionAnswer,
  type AskSentenceQuestionParams,
  type ExplainSentenceParams,
  type SentenceExplanation,
  type SentenceQuestionAnswer,
} from '../tutor/sentenceTutor';
import {
  buildUnavailablePhraseAudit,
  buildUnavailableScenarioAudit,
  type AuditPhrasesParams,
  type AuditScenarioParams,
  type PhraseAuditResult,
  type ScenarioAuditResult,
} from '../maintenance/contentPolish';
import {
  buildLocalQuickReactionSummary,
  type EvaluateQuickReactionsParams,
  type QuickReactionSummaryResult,
} from '../spontaneity/quickReaction';
import {
  buildLocalLearningInsights,
  type GenerateLearningInsightsParams,
  type LearningInsightsResult,
} from '../analytics/learningInsights';
import { isReactionPhrase } from '../phrasebook/phrasebook';
import {
  buildFallbackCustomScenario,
  type GenerateScenarioParams,
} from '../scenarios/scenarioGenerator';
import type {
  AiConversationClient,
  EvaluatePronunciationParams,
  EvaluateReviewParams,
  SendTurnParams,
} from './client';

const JAPANESE_CHAR_REGEX = /[\u3040-\u30ff\u3400-\u9fff]/;

export function containsJapanese(text: string): boolean {
  return JAPANESE_CHAR_REGEX.test(text);
}

type CoachTemplate = {
  keywords: string[];
  simple: string;
  simpleNote: string;
  natural: string;
  naturalNote: string;
  explanation: string;
  japanese: string;
  nuanceNote: string;
};

const COACH_TEMPLATES: CoachTemplate[] = [
  {
    keywords: ['オーツ', 'ミルク', '豆乳', '変更', '変え'],
    simple: 'Oat milk, please.',
    simpleNote: '単語だけでもしっかり通じます。',
    natural: 'Could I switch to oat milk?',
    naturalNote: '「switch to 〜」で変更を丁寧にお願いできます。',
    explanation: 'まずは「Oat milk, please.」でもOKですが、「Could I switch to 〜?」を覚えるとカフェ以外でも使えます！',
    japanese: 'オーツミルクに変更できますか？',
    nuanceNote: '「switch to 〜」は別の選択肢に変えたいときの万能表現です。',
  },
  {
    keywords: ['テイクアウト', '持ち帰', '店内'],
    simple: 'To go, please.',
    simpleNote: '短く言い切って一番よく使う表現です。',
    natural: 'Could I have that to go, please?',
    naturalNote: '丁寧なフルセンテンスの言い方です。',
    explanation: 'テイクアウトは「take out」より「to go」と言うととても自然です！',
    japanese: 'テイクアウトでお願いします。',
    nuanceNote: '店内なら「For here, please.」と答えます。',
  },
  {
    keywords: ['駅', '道', 'どこ', '行き方', '歩'],
    simple: 'Where is the station?',
    simpleNote: '場所を聞くいちばんシンプルな質問です。',
    natural: 'How long does it take on foot?',
    naturalNote: '徒歩での所要時間も一緒に聞けます。',
    explanation: '場所を聞くなら「Where is 〜?」、時間なら「How long does it take?」を使い分けると便利です。',
    japanese: '歩いてどのくらいかかりますか？',
    nuanceNote: '「on foot」の代わりに「by train」などにも変えられます。',
  },
  {
    keywords: ['おすすめ', '人気', '何がいい'],
    simple: 'What is good here?',
    simpleNote: 'カジュアルで聞きやすい表現です。',
    natural: 'What do you recommend here?',
    naturalNote: 'レストランやカフェの定番表現です。',
    explanation: '「recommend（おすすめする）」は旅行でも日常でも頻出です。まずは短く口に出してみましょう！',
    japanese: 'こちらのおすすめは何ですか？',
    nuanceNote: '店員さんと自然に会話を始める便利な一言です。',
  },
  {
    keywords: ['のんびり', 'ゆっくり', '休', '家'],
    simple: 'I want to relax at home.',
    simpleNote: 'そのまま意味が伝わる簡単な文です。',
    natural: 'I just want to take it easy this weekend.',
    naturalNote: 'ネイティブらしい自然な口語表現です。',
    explanation: '「take it easy」は「力を抜いてのんびり過ごす」というニュアンスで雑談によく使われます。',
    japanese: '今週末はのんびり過ごしたいです。',
    nuanceNote: 'リラックスして過ごしたいときの定番フレーズです。',
  },
];

const FALLBACK_COACH: Record<string, CoachTemplate> = {
  'cafe-order': COACH_TEMPLATES[0],
  'asking-directions': COACH_TEMPLATES[2],
  'casual-smalltalk': COACH_TEMPLATES[4],
  'restaurant-dining': COACH_TEMPLATES[3],
};

type RoleplayReply = {
  aiMessage: string;
  japaneseTranslation: string;
  hints: SuggestedResponse[];
};

const ROLEPLAY_TURNS: Record<string, RoleplayReply[]> = {
  'cafe-order': [
    {
      aiMessage: 'Sure thing! What size would you like — small, medium, or large?',
      japaneseTranslation: 'かしこまりました！サイズはスモール、ミディアム、ラージのどれになさいますか？',
      hints: [
        { english: 'Medium, please.', japanese: 'ミディアムでお願いします。' },
        { english: 'Can I make it a large?', japanese: 'ラージサイズにできますか？' },
        { english: 'Could I have less ice?', japanese: '氷を少なめにできますか？' },
      ],
    },
    {
      aiMessage: 'Got it! And is that for here or to go today?',
      japaneseTranslation: '分かりました！店内でお召し上がりですか、それともテイクアウトですか？',
      hints: [
        { english: 'To go, please.', japanese: 'テイクアウトでお願いします。' },
        { english: 'For here, please.', japanese: '店内で飲みます。' },
        { english: 'I will also take a blueberry muffin.', japanese: 'ブルーベリーマフィンもください。' },
      ],
    },
    {
      aiMessage: 'Perfect! That comes to five dollars fifty. Would you like to pay by card?',
      japaneseTranslation: 'ありがとうございます！合計5ドル50セントです。カードでお支払いされますか？',
      hints: [
        { english: 'Yes, by card please.', japanese: 'はい、カードでお願いします。' },
        { english: 'Can I tap my phone?', japanese: 'スマホのタッチ決済は使えますか？' },
        { english: 'Here you go. Thank you!', japanese: 'どうぞ。ありがとうございます！' },
      ],
    },
  ],
  'asking-directions': [
    {
      aiMessage: 'Oh, it is really close! Just go straight down this street and turn left at the light.',
      japaneseTranslation: 'ああ、すぐ近くですよ！この道をまっすぐ行って信号で左に曲がってください。',
      hints: [
        { english: 'How long does it take on foot?', japanese: '歩いてどのくらいかかりますか？' },
        { english: 'Is it next to the convenience store?', japanese: 'コンビニの隣ですか？' },
        { english: 'Turn left at the light, right?', japanese: '信号で左に曲がるんですよね？' },
      ],
    },
    {
      aiMessage: 'Yes, about a five-minute walk! You will see the big sign right on your right.',
      japaneseTranslation: 'はい、歩いて5分ほどですよ！右手に大きな看板が見えてきます。',
      hints: [
        { english: 'Got it, thank you so much!', japanese: '分かりました、ありがとうございます！' },
        { english: 'That is really helpful.', japanese: 'とても助かります。' },
        { english: 'Have a great day!', japanese: '良い一日を！' },
      ],
    },
  ],
  'casual-smalltalk': [
    {
      aiMessage: 'That sounds lovely! Sometimes a quiet weekend is the best kind. Any good food plans?',
      japaneseTranslation: '素敵ですね！静かな週末が一番いい時もありますよね。美味しいものの予定はありますか？',
      hints: [
        { english: 'I want to try a new ramen shop.', japanese: '新しいラーメン屋さんに行きたいです。' },
        { english: 'I might cook pasta at home.', japanese: '家でパスタを作るかもしれません。' },
        { english: 'How about you? What are you up to?', japanese: 'あなたはどうですか？何か予定ありますか？' },
      ],
    },
    {
      aiMessage: 'Oh nice! I might go for a short hike on Sunday if the weather stays sunny.',
      japaneseTranslation: 'いいですね！天気が晴れたら日曜日に軽くハイキングに行くかもしれません。',
      hints: [
        { english: 'That sounds really refreshing!', japanese: 'リフレッシュできそうですね！' },
        { english: 'I hope the weather is nice.', japanese: 'いい天気だといいですね。' },
        { english: 'Enjoy your weekend!', japanese: '良い週末を！' },
      ],
    },
  ],
  'restaurant-dining': [
    {
      aiMessage: 'Our tomato basil pasta and grilled chicken are super popular today! Would you like to hear the specials?',
      japaneseTranslation: '今日はトマトバジルパスタとグリルチキンがとても人気です！おすすめメニューも聞きますか？',
      hints: [
        { english: 'I will try the tomato basil pasta.', japanese: 'トマトバジルパスタにしてみます。' },
        { english: 'Yes, please tell me the specials.', japanese: 'はい、おすすめを教えてください。' },
        { english: 'Does it have any nuts?', japanese: 'ナッツは入っていますか？' },
      ],
    },
    {
      aiMessage: 'Great choice! I will bring that right out for you. Anything else for now?',
      japaneseTranslation: '素晴らしい選択です！すぐにお持ちしますね。他に今のところございますか？',
      hints: [
        { english: 'That is all for now, thank you.', japanese: '今のところは以上です、ありがとう。' },
        { english: 'Could I also get a glass of water?', japanese: 'お水も1杯いただけますか？' },
        { english: 'Could we get the check later?', japanese: 'お会計は後でお願いできますか？' },
      ],
    },
  ],
  'airport-immigration': [
    {
      aiMessage: 'Got it, welcome! How long will you be staying in the country?',
      japaneseTranslation: '分かりました、ようこそ！どのくらい滞在されますか？',
      hints: [
        { english: 'I will be staying for five days.', japanese: '5日間滞在します。' },
        { english: 'Just for the weekend.', japanese: '週末だけです。' },
        { english: 'Here is my return ticket.', japanese: '帰りのチケットはこちらです。' },
      ],
    },
    {
      aiMessage: 'Sounds great. And where are you staying during your trip?',
      japaneseTranslation: 'いいですね。ご滞在中はどちらに宿泊されますか？',
      hints: [
        { english: 'At the Harbor View Hotel downtown.', japanese: 'ダウンタウンのハーバービューホテルです。' },
        { english: 'At a friend’s house near the station.', japanese: '駅の近くの友達の家です。' },
        { english: 'Here is the hotel address on my phone.', japanese: 'スマホにホテルの住所があります。' },
      ],
    },
  ],
  'business-intro': [
    {
      aiMessage: 'Oh nice! How long have you been working on that team?',
      japaneseTranslation: 'いいですね！そのチームにはどのくらい在籍されていますか？',
      hints: [
        { english: 'About two years now.', japanese: 'もう2年ほどになります。' },
        { english: 'I actually joined last month.', japanese: '実は先月入ったばかりです。' },
        { english: 'How about you? What do you focus on?', japanese: 'あなたはどうですか？どんな担当ですか？' },
      ],
    },
    {
      aiMessage: 'Awesome! I am really looking forward to collaborating with you on this project.',
      japaneseTranslation: '素晴らしいですね！このプロジェクトで一緒に協力できるのが楽しみです。',
      hints: [
        { english: 'Me too! Feel free to message me anytime.', japanese: '私もです！いつでも気軽に連絡してください。' },
        { english: 'Same here, thank you!', japanese: 'こちらこそ、ありがとうございます！' },
        { english: 'Should we schedule a quick sync next week?', japanese: '来週、軽く話す時間を入れましょうか？' },
      ],
    },
  ],
  'food-movies-favorites': [
    {
      aiMessage: 'That sounds awesome! What makes it your favorite?',
      japaneseTranslation: 'すごくいいですね！どんなところが一番好きですか？',
      hints: [
        { english: 'It is easy to watch and makes me laugh.', japanese: '気楽に観られて笑えるところです。' },
        { english: 'The music and atmosphere are amazing.', japanese: '音楽と雰囲気が最高なんです。' },
        { english: 'What kind of movies do you usually like?', japanese: '普段はどんな映画が好きですか？' },
      ],
    },
    {
      aiMessage: 'I will definitely check that out! And what is your go-to snack when watching?',
      japaneseTranslation: 'ぜひ観てみます！観るときの定番のおやつや飲み物は何ですか？',
      hints: [
        { english: 'Popcorn and iced tea, always!', japanese: 'いつもポップコーンとアイスティーです！' },
        { english: 'Just hot coffee or chocolate.', japanese: '温かいコーヒーかチョコだけです。' },
        { english: 'I like grabbing ramen after a movie.', japanese: '映画の後にラーメンを食べるのが好きです。' },
      ],
    },
  ],
};

function selectCoachTemplate(text: string, scenario: Scenario): CoachTemplate {
  for (const tpl of COACH_TEMPLATES) {
    if (tpl.keywords.some((kw) => text.includes(kw))) {
      return tpl;
    }
  }
  return (
    FALLBACK_COACH[scenario.id] ?? {
      keywords: [],
      simple: scenario.initialHints[0]?.english ?? 'Could you help me with that?',
      simpleNote: 'まずは短くこの表現から始めてみましょう。',
      natural: scenario.initialHints[1]?.english ?? 'I would really appreciate your help.',
      naturalNote: '少し丁寧で自然な言い換えです。',
      explanation: '言いたいことを日本語で出せただけで大きな一歩です！どちらかを声に出して言ってみましょう。',
      japanese: text.trim().slice(0, 40) || scenario.initialHints[0]?.japanese || 'ていねいに伝える表現',
      nuanceNote: 'デモモードの提案です。Gemini APIキーを設定するとどんな日本語にも個別対応できます。',
    }
  );
}

function getNextRoleplayReply(scenario: Scenario, turnCount: number): RoleplayReply {
  const scripted = ROLEPLAY_TURNS[scenario.id];
  if (scripted && scripted.length > 0) {
    return scripted[turnCount % scripted.length];
  }
  return {
    aiMessage: 'That makes sense! Tell me a little more about that.',
    japaneseTranslation: 'なるほど、よく分かります！もう少し詳しく教えてください。',
    hints: scenario.initialHints.slice(0, 3),
  };
}

function computeTokenOverlap(a: string, b: string): number {
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 1)
    );
  const tokensA = tokenize(a);
  const tokensB = tokenize(b);
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let match = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) match += 1;
  }
  return match / Math.min(tokensA.size, tokensB.size);
}

function buildDemoPronunciationFeedback(targetPhrase: string): PronunciationFeedback {
  const lower = targetPhrase.toLowerCase();
  const issues: PronunciationFeedback['issues'] = [];

  if (lower.includes('latte') || lower.includes('light') || lower.includes('please')) {
    const word = lower.includes('latte') ? 'latte' : lower.includes('light') ? 'light' : 'please';
    issues.push({
      word,
      heardAs: 'L の舌の位置が少し後ろ寄り',
      tipJa: '舌先を上の前歯の裏にしっかり当ててから弾くように出すと英語らしい L になります。',
    });
  }

  if (lower.includes('that') || lower.includes('thank') || lower.includes('the ')) {
    const word = lower.includes('thank') ? 'thank' : lower.includes('that') ? 'that' : 'the';
    issues.push({
      word,
      heardAs: 'TH がサ行・ザ行寄り',
      tipJa: '舌先を上下の前歯で軽く挟んで、息をそっと漏らしながら発音すると一気に通じやすくなります。',
    });
  }

  if (issues.length === 0) {
    const firstWord = targetPhrase.trim().split(/\s+/)[0]?.replace(/[^a-zA-Z']/g, '') || 'stress';
    issues.push({
      word: firstWord,
      heardAs: 'デモ判定（APIキー設定で実音声解析）',
      tipJa: '一番伝えたい語を少し長め・高めに言うと自然な英語のリズムになります。',
    });
  }

  return {
    score: 82,
    clarityLabel: 'good',
    summaryJa:
      'デモモードの発音チェック見本です。設定画面でGemini APIキーを入れると、あなたの実際の音声から認識結果と発音のクセを解析します。',
    issues: issues.slice(0, 2),
  };
}

export class DemoConversationClient implements AiConversationClient {
  readonly kind = 'demo' as const;

  async sendTurn(params: SendTurnParams): Promise<GeminiTurnResponse> {
    const userText =
      params.input.type === 'text'
        ? params.input.text.trim()
        : params.currentMode === 'coach'
          ? params.pendingCoachTarget ?? params.scenario.initialHints[0]?.english ?? 'Could I switch to oat milk?'
          : params.scenario.initialHints[0]?.english ?? 'Can I get an iced latte, please?';

    const modelTurnsSoFar = params.history.filter((h) => h.role === 'model').length;
    const isJapaneseInput = containsJapanese(userText);

    if (isJapaneseInput) {
      const tpl = selectCoachTemplate(userText, params.scenario);
      return {
        mode: 'coach',
        detectedLanguage: 'ja',
        userTranscript: userText,
        aiMessage: 'ナイス質問！言いたいことに近い英語を2案用意しました。どちらか声に出してみましょう。',
        japaneseTranslation: tpl.explanation,
        suggestedResponses: [
          { english: tpl.simple, japanese: 'まずは簡単な表現で言ってみる' },
          { english: tpl.natural, japanese: 'より自然な表現で言ってみる' },
          { english: 'Let me try saying it!', japanese: '声に出して試してみる' },
        ],
        coachAdvice: {
          simpleOption: { english: tpl.simple, japaneseNote: tpl.simpleNote },
          naturalOption: { english: tpl.natural, japaneseNote: tpl.naturalNote },
          explanation: tpl.explanation,
          repeatPrompt: 'どちらか好きな方を声に出して（または入力して）リピートすると会話に戻ります！',
        },
        grammarFeedback: null,
        pronunciationFeedback: null,
        extractedPhrase: {
          english: tpl.natural,
          japanese: tpl.japanese,
          simpleAlternative: tpl.simple,
          nuanceNote: tpl.nuanceNote,
        },
        coachRepeatPassed: false,
      };
    }

    const nextReply = getNextRoleplayReply(params.scenario, Math.max(0, modelTurnsSoFar - 1));
    const completingCoach = params.currentMode === 'coach';

    return {
      mode: 'roleplay',
      detectedLanguage: 'en',
      userTranscript: userText,
      aiMessage: nextReply.aiMessage,
      japaneseTranslation: nextReply.japaneseTranslation,
      suggestedResponses: nextReply.hints,
      coachAdvice: null,
      grammarFeedback: completingCoach
        ? {
            original: userText,
            corrected: userText,
            naturalAlternative: params.pendingCoachTarget ?? userText,
            explanationJa: 'ばっちり声に出せました！それではロールプレイの続きに戻りましょう。',
            isGreat: true,
          }
        : {
            original: userText,
            corrected: userText,
            naturalAlternative: nextReply.hints[0]?.english ?? userText,
            explanationJa:
              params.input.type === 'audio'
                ? 'デモモードでは音声の精密添削は省略しています。設定画面でGemini APIキーを入れると実際の音声認識・文法添削が使えます。'
                : 'しっかり意図が伝わる英語です！この調子でもう1ターン続けてみましょう。',
            isGreat: true,
          },
      pronunciationFeedback:
        params.input.type === 'audio' ? buildDemoPronunciationFeedback(userText) : null,
      extractedPhrase: null,
      coachRepeatPassed: completingCoach,
      completedMissionIndices: Array.from(
        { length: Math.min(3, Math.max(1, params.history.filter((h) => h.role === 'user').length + 1)) },
        (_, i) => i
      ),
    };
  }

  async evaluateReview(params: EvaluateReviewParams) {
    if (params.input.type === 'audio') {
      return {
        passed: true,
        userTranscript: params.phrase.english,
        feedbackJa: 'デモモードで確認しました！APIキーを設定すると実際の音声発話から自動判定します。',
        naturalExample: params.phrase.english,
        pronunciationFeedback: buildDemoPronunciationFeedback(params.phrase.english),
      };
    }

    const text = params.input.text.trim();
    const overlapMain = computeTokenOverlap(text, params.phrase.english);
    const overlapAlt = params.phrase.simpleAlternative
      ? computeTokenOverlap(text, params.phrase.simpleAlternative)
      : 0;

    if (isReactionPhrase(params.phrase)) {
      const wordCount = text.split(/\s+/).filter(Boolean).length;
      const passed =
        Math.max(overlapMain, overlapAlt) >= 0.25 ||
        (!containsJapanese(text) && wordCount >= 2);
      return {
        passed,
        userTranscript: text,
        feedbackJa: passed
          ? `自然な返答です！例えば「${params.phrase.english}」もよく使われます。`
          : `相手の発言に対する返答として、「${params.phrase.english}」のように声に出してみましょう。`,
        naturalExample: params.phrase.english,
        pronunciationFeedback: null,
      };
    }

    const passed = Math.max(overlapMain, overlapAlt) >= 0.4;

    return {
      passed,
      userTranscript: text,
      feedbackJa: passed
        ? 'バッチリ言えています！リズムよく口から出ていますね。'
        : `あと少し！「${params.phrase.english}」を声に出して思い出してみましょう。`,
      naturalExample: params.phrase.english,
      pronunciationFeedback: null,
    };
  }

  async evaluatePronunciation(
    params: EvaluatePronunciationParams
  ): Promise<PronunciationEvalResponse> {
    const transcript =
      params.input.type === 'text' && params.input.text.trim()
        ? params.input.text.trim()
        : params.targetEnglish;

    return {
      userTranscript: transcript,
      pronunciationFeedback: buildDemoPronunciationFeedback(params.targetEnglish),
    };
  }

  async generateScenario(params: GenerateScenarioParams): Promise<Scenario> {
    return buildFallbackCustomScenario(params);
  }

  async generateLearningInsights(
    params: GenerateLearningInsightsParams
  ): Promise<LearningInsightsResult> {
    return buildLocalLearningInsights(params);
  }

  async evaluateQuickReactions(
    params: EvaluateQuickReactionsParams
  ): Promise<QuickReactionSummaryResult> {
    return buildLocalQuickReactionSummary(params.attempts);
  }

  async explainSentence(params: ExplainSentenceParams): Promise<SentenceExplanation> {
    return buildLocalSentenceExplanation(params.target);
  }

  async askSentenceQuestion(
    params: AskSentenceQuestionParams
  ): Promise<SentenceQuestionAnswer> {
    return buildLocalSentenceQuestionAnswer(params);
  }

  async auditPhrases(params: AuditPhrasesParams): Promise<PhraseAuditResult> {
    return buildUnavailablePhraseAudit(params);
  }

  async auditCustomScenario(params: AuditScenarioParams): Promise<ScenarioAuditResult> {
    return buildUnavailableScenarioAudit(params);
  }
}
