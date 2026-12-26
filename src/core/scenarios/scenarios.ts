import type { PhraseItem, Scenario, ScenarioCategory } from '../types';

export const CATEGORY_LABELS: Record<ScenarioCategory, string> = {
  daily: '日常',
  travel: '旅行',
  business: 'ビジネス',
  freetalk: 'フリートーク',
};

export const LEVEL_LABELS = {
  beginner: '初級',
  intermediate: '中級',
  advanced: '上級',
} as const;

export const SCENARIOS: Scenario[] = [
  {
    id: 'cafe-order',
    titleJa: 'カフェでカスタマイズ注文',
    titleEn: 'Ordering at a Cafe',
    category: 'daily',
    level: 'beginner',
    estimatedMinutes: 4,
    descriptionJa: 'ミルクの変更やテイクアウトなど、普段のカフェ注文を短い英語で練習します。',
    aiRole: 'Friendly coffee shop barista in Seattle',
    aiPersonaPrompt:
      'You are a warm, upbeat barista at a cozy neighborhood cafe. Keep turns short (1-2 simple sentences) and naturally ask about size, milk preference, hot/iced, or whether the drink is for here or to go.',
    openingMessageEn: 'Hi there! Welcome in. What can I get started for you today?',
    openingMessageJa: 'こんにちは！いらっしゃいませ。本日は何をご注文されますか？',
    initialHints: [
      { english: 'Can I get an iced latte, please?', japanese: 'アイスラテをひとつください。' },
      { english: 'Could I switch to oat milk?', japanese: 'オーツミルクに変更できますか？' },
      { english: 'I will have it to go, please.', japanese: 'テイクアウトでお願いします。' },
    ],
    warmupPhrases: [
      {
        id: 'cafe-w1',
        english: 'Can I get a tall iced latte, please?',
        japanese: 'トールのアイスラテをひとつください。',
        tipJa: '「Can I get ...?」はネイティブが毎日使う一番万能な注文表現です。',
      },
      {
        id: 'cafe-w2',
        english: 'Could I have that with oat milk?',
        japanese: 'それをオーツミルクにしてもらえますか？',
        tipJa: '「with + カスタム内容」を後ろに足すだけで簡単にアレンジできます。',
      },
      {
        id: 'cafe-w3',
        english: 'To go, please.',
        japanese: 'テイクアウトでお願いします。',
        tipJa: '店内なら「For here, please.」。短く言い切って大丈夫です。',
      },
      {
        id: 'cafe-w4',
        english: 'How much is it in total?',
        japanese: '合計でいくらですか？',
        tipJa: '「in total」を添えると、全部合わせた金額を聞けます。',
      },
    ],
  },
  {
    id: 'asking-directions',
    titleJa: '駅やカフェへの道案内',
    titleEn: 'Asking for Directions',
    category: 'daily',
    level: 'beginner',
    estimatedMinutes: 4,
    descriptionJa: '最寄り駅や近くのお店までの行き方・所要時間を尋ねる定番フレーズを練習します。',
    aiRole: 'Kind local resident walking nearby',
    aiPersonaPrompt:
      'You are a friendly local who knows the neighborhood well. Give simple, clear directions using landmarks like traffic lights, convenience stores, and corners in 1-2 short sentences.',
    openingMessageEn: 'Hey, you look a little lost! Are you looking for somewhere nearby?',
    openingMessageJa: 'こんにちは、少し道に迷われているようですね。どこかお探しですか？',
    initialHints: [
      { english: 'Excuse me, where is the nearest station?', japanese: 'すみません、最寄り駅はどこですか？' },
      { english: 'How long does it take on foot?', japanese: '歩いてどのくらいかかりますか？' },
      { english: 'Should I turn left at the corner?', japanese: 'あの角で左に曲がればいいですか？' },
    ],
    warmupPhrases: [
      {
        id: 'dir-w1',
        english: 'Excuse me, how do I get to the station?',
        japanese: 'すみません、駅へはどう行けばいいですか？',
        tipJa: '「how do I get to ...?」は目的地を聞くときの定番フレーズです。',
      },
      {
        id: 'dir-w2',
        english: 'Is it within walking distance?',
        japanese: '歩いて行ける距離ですか？',
        tipJa: '「walkable?」と同じ意味で、丁寧で使いやすい表現です。',
      },
      {
        id: 'dir-w3',
        english: 'How long does it take from here?',
        japanese: 'ここからどのくらい時間がかかりますか？',
        tipJa: '最後に「on foot（徒歩で）」「by train（電車で）」を足せます。',
      },
      {
        id: 'dir-w4',
        english: 'Got it, thank you so much!',
        japanese: '分かりました、ありがとうございます！',
        tipJa: '理解したときの「Got it!」は会話が一気に自然になります。',
      },
    ],
  },
  {
    id: 'casual-smalltalk',
    titleJa: '週末の過ごし方・雑談',
    titleEn: 'Casual Weekend Small Talk',
    category: 'daily',
    level: 'beginner',
    estimatedMinutes: 5,
    descriptionJa: '友達や同僚との「最近どう？」「週末何する？」を気負わず返す練習です。',
    aiRole: 'Friendly neighbor or colleague named Sam',
    aiPersonaPrompt:
      'You are Sam, an approachable friend chatting over lunch. Ask light, easy questions about the weekend, food, movies, or hobbies in 1-2 encouraging sentences.',
    openingMessageEn: 'Happy Friday! Do you have any fun plans for the weekend?',
    openingMessageJa: '金曜日ですね！週末は何か楽しい予定はありますか？',
    initialHints: [
      { english: 'Not much, I just want to relax at home.', japanese: '特にないです、家でのんびりしたいです。' },
      { english: 'I am planning to see a movie.', japanese: '映画を観に行く予定です。' },
      { english: 'Sounds nice! How about you?', japanese: 'いいですね！あなたはどうですか？' },
    ],
    warmupPhrases: [
      {
        id: 'talk-w1',
        english: 'I am just going to take it easy.',
        japanese: 'のんびり過ごす予定です。',
        tipJa: '「take it easy」はリラックスする・気楽に過ごす、の超便利表現です。',
      },
      {
        id: 'talk-w2',
        english: 'I have been watching a new show lately.',
        japanese: '最近、新しいドラマを観ています。',
        tipJa: '「lately（最近）」を文末につけると雑談が一気に広がります。',
      },
      {
        id: 'talk-w3',
        english: 'That sounds really fun!',
        japanese: 'それはすごく楽しそうですね！',
        tipJa: 'まずはリアクションを一言返してから自分の話を続けると楽になります。',
      },
      {
        id: 'talk-w4',
        english: 'What about you? Any plans?',
        japanese: 'あなたはどうですか？何か予定ありますか？',
        tipJa: '質問を相手に返せば、自分が長く話さなくても会話が続きます。',
      },
    ],
  },
  {
    id: 'restaurant-dining',
    titleJa: 'レストランでおすすめを聞いて注文',
    titleEn: 'Ordering at a Restaurant',
    category: 'daily',
    level: 'beginner',
    estimatedMinutes: 5,
    descriptionJa: 'おすすめメニューの確認、アレルギー・量・お会計まで一連の流れを話します。',
    aiRole: 'Polite and cheerful restaurant server',
    aiPersonaPrompt:
      'You are a welcoming server at a casual bistro. Offer simple menu recommendations, confirm drinks or dietary needs, and respond naturally in 1-2 short sentences.',
    openingMessageEn: 'Welcome! Here is the menu. Can I start you off with something to drink?',
    openingMessageJa: 'いらっしゃいませ！メニューはこちらです。まずお飲み物はいかがですか？',
    initialHints: [
      { english: 'Just water for now, please.', japanese: 'とりあえずお水だけお願いします。' },
      { english: 'What do you recommend here?', japanese: 'こちらのおすすめは何ですか？' },
      { english: 'Could we have a few more minutes?', japanese: 'もう少しだけ時間をいただけますか？' },
    ],
    warmupPhrases: [
      {
        id: 'rest-w1',
        english: 'What do you recommend?',
        japanese: 'おすすめは何ですか？',
        tipJa: '迷ったときはまずこの一言。店員さんとの会話が楽しく始まります。',
      },
      {
        id: 'rest-w2',
        english: 'I need a few more minutes to decide.',
        japanese: '決めるのにもう少し時間が必要です。',
        tipJa: '焦って注文せず、笑顔で伝えれば問題ありません。',
      },
      {
        id: 'rest-w3',
        english: 'Does this dish have any nuts?',
        japanese: 'この料理にナッツは入っていますか？',
        tipJa: '苦手なもの・アレルギーを確認するときにそのまま使えます。',
      },
      {
        id: 'rest-w4',
        english: 'Could we get the check, please?',
        japanese: 'お会計をお願いできますか？',
        tipJa: '「check」は主にアメリカ、「bill」はイギリスなどでよく使われます。',
      },
    ],
  },
  {
    id: 'airport-hotel',
    titleJa: 'ホテルのチェックインと要望',
    titleEn: 'Hotel Check-in & Requests',
    category: 'travel',
    level: 'beginner',
    estimatedMinutes: 5,
    descriptionJa: '予約の確認、朝食時間、荷物の預かりなど旅行で困りやすい会話を練習します。',
    aiRole: 'Helpful hotel front desk receptionist',
    aiPersonaPrompt:
      'You are a courteous front desk receptionist at a boutique hotel. Confirm the reservation, explain breakfast or Wi-Fi briefly, and answer guest requests clearly in 1-2 short sentences.',
    openingMessageEn: 'Good afternoon! Welcome to Harbor View Hotel. Are you checking in today?',
    openingMessageJa: 'こんにちは！ハーバービューホテルへようこそ。本日チェックインでしょうか？',
    initialHints: [
      { english: 'Yes, I have a reservation under Tanaka.', japanese: 'はい、タナカの名前で予約しています。' },
      { english: 'What time is breakfast served?', japanese: '朝食は何時からですか？' },
      { english: 'Could you hold my luggage for a while?', japanese: 'しばらく荷物を預かってもらえますか？' },
    ],
    warmupPhrases: [
      {
        id: 'hotel-w1',
        english: 'I have a reservation under my name.',
        japanese: '自分の名前で予約しています。',
        tipJa: '「under + 名前」で予約名をスムーズに伝えられます。',
      },
      {
        id: 'hotel-w2',
        english: 'What time is check-out tomorrow?',
        japanese: '明日のチェックアウトは何時ですか？',
        tipJa: '「check-out」を「breakfast」に変えるだけで色々聞けます。',
      },
      {
        id: 'hotel-w3',
        english: 'Is Wi-Fi included in the room?',
        japanese: 'お部屋にWi-Fiは含まれていますか？',
        tipJa: '「Is ... included?」は料金に含まれているか聞く便利な型です。',
      },
      {
        id: 'hotel-w4',
        english: 'Could I have an extra towel, please?',
        japanese: 'タオルをもう1枚いただけますか？',
        tipJa: '「an extra 〜」は「追加の〜」を頼むときに大活躍します。',
      },
    ],
  },
  {
    id: 'work-standup',
    titleJa: '朝会・オンライン会議の進捗共有',
    titleEn: 'Daily Standup Update',
    category: 'business',
    level: 'intermediate',
    estimatedMinutes: 5,
    descriptionJa: '昨日やったこと・今日の予定・相談したいブロッカーを簡潔に共有する練習です。',
    aiRole: 'Supportive team lead on a daily standup call',
    aiPersonaPrompt:
      'You are a friendly engineering/product team lead hosting a brief daily standup. Ask follow-up questions about progress, priorities, or blockers in 1-2 natural, concise sentences.',
    openingMessageEn: 'Morning everyone! Thanks for joining. How is your main task going today?',
    openingMessageJa: 'おはようございます！参加ありがとうございます。今日のメインタスクの進捗はいかがですか？',
    initialHints: [
      { english: 'It is mostly on track, just finishing review.', japanese: 'だいたい順調で、レビューを仕上げているところです。' },
      { english: 'I ran into a small issue yesterday.', japanese: '昨日、少し問題にぶつかりました。' },
      { english: 'Could we sync briefly after this call?', japanese: 'この後少しだけ相談できますか？' },
    ],
    warmupPhrases: [
      {
        id: 'work-w1',
        english: 'Yesterday, I wrapped up the initial draft.',
        japanese: '昨日は最初のドラフトを仕上げました。',
        tipJa: '「wrap up」は「まとめる・仕上げる」を表す定番ビジネス表現です。',
      },
      {
        id: 'work-w2',
        english: 'Today, I am focusing on testing the new flow.',
        japanese: '今日は新しいフローのテストに集中します。',
        tipJa: '「I am focusing on ...」で今日の優先事項が簡潔に伝わります。',
      },
      {
        id: 'work-w3',
        english: 'I am slightly blocked on the API spec.',
        japanese: 'API仕様のところで少し止まっています。',
        tipJa: '「blocked on ...」で困っている点を角を立てずに共有できます。',
      },
      {
        id: 'work-w4',
        english: 'No blockers on my end today.',
        japanese: '今日は特に問題はありません。',
        tipJa: '「on my end（自分側では）」を添えるととても自然です。',
      },
    ],
  },
  {
    id: 'weekend-opinion',
    titleJa: '最近の趣味・気になる話題でフリートーク',
    titleEn: 'Opinions & Hobbies Free Talk',
    category: 'freetalk',
    level: 'intermediate',
    estimatedMinutes: 6,
    descriptionJa: '理由をひと言添えながら、自分の好きなことや最近のニュースについて意見を交わします。',
    aiRole: 'Curious conversation partner named Alex',
    aiPersonaPrompt:
      'You are Alex, a thoughtful and curious language exchange partner. Keep turns concise (1-2 sentences) and ask open-ended follow-up questions that invite reasons and simple opinions.',
    openingMessageEn: 'Hey! Lately I have been trying to build better daily habits. What is something you enjoy doing every day?',
    openingMessageJa: 'やあ！最近は良い毎日の習慣を作ろうとしているんだ。毎日楽しんでやっていることはありますか？',
    initialHints: [
      { english: 'I like going for a short walk every morning.', japanese: '毎朝少し散歩するのが好きです。' },
      { english: 'I am trying to study English for ten minutes a day.', japanese: '毎日10分英語を勉強しようとしています。' },
      { english: 'What kind of habit are you working on?', japanese: 'どんな習慣に取り組んでいるんですか？' },
    ],
    warmupPhrases: [
      {
        id: 'free-w1',
        english: 'The main reason is that it clears my mind.',
        japanese: '一番の理由は、頭がすっきりするからです。',
        tipJa: '理由を述べるときに「The main reason is that ...」で話し始めると整理されます。',
      },
      {
        id: 'free-w2',
        english: 'To be honest, it was hard at first.',
        japanese: '正直に言うと、最初は難しかったです。',
        tipJa: '「To be honest」を置くと考える時間を自然に作れます。',
      },
      {
        id: 'free-w3',
        english: 'I feel like consistency matters the most.',
        japanese: '継続することが一番大事だと感じます。',
        tipJa: '「I feel like ...」でやわらかく自分の意見を伝えられます。',
      },
    ],
  },
];

export function getScenarioById(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

export function createSampleStarterPhrases(now = Date.now()): PhraseItem[] {
  return [
    {
      id: 'sample-oat-milk',
      english: 'Could I switch to oat milk?',
      japanese: 'オーツミルクに変更できますか？',
      simpleAlternative: 'Oat milk, please.',
      nuanceNote: '「switch to 〜」でミルクやメニューの変更を丁寧に伝えられます。',
      scenarioId: 'cafe-order',
      scenarioTitleJa: 'カフェでカスタマイズ注文',
      source: 'coach',
      createdAt: now - 1000 * 60 * 60 * 24,
      lastReviewedAt: null,
      nextReviewAt: now - 1000,
      reviewCount: 0,
      masteryLevel: 0,
    },
    {
      id: 'sample-take-on-foot',
      english: 'How long does it take on foot?',
      japanese: '歩いてどのくらいかかりますか？',
      simpleAlternative: 'How far is it walking?',
      nuanceNote: '所要時間を聞く万能表現。「on foot」を「by bus」などに差し替え可能です。',
      scenarioId: 'asking-directions',
      scenarioTitleJa: '駅やカフェへの道案内',
      source: 'coach',
      createdAt: now - 1000 * 60 * 60 * 12,
      lastReviewedAt: null,
      nextReviewAt: now - 1000,
      reviewCount: 0,
      masteryLevel: 0,
    },
    {
      id: 'sample-take-it-easy',
      english: 'I just want to take it easy.',
      japanese: 'のんびり過ごしたいだけです。',
      simpleAlternative: 'I want to relax.',
      nuanceNote: '週末の予定で「特に何もしないよ」と言いたいときの自然な口語表現です。',
      scenarioId: 'casual-smalltalk',
      scenarioTitleJa: '週末の過ごし方・雑談',
      source: 'coach',
      createdAt: now - 1000 * 60 * 60 * 6,
      lastReviewedAt: null,
      nextReviewAt: now - 1000,
      reviewCount: 0,
      masteryLevel: 0,
    },
  ];
}
