import type { Scenario } from '../types';

export type PatternDrillSlot = {
  id: string;
  slotJa: string;
  fullEnglish: string;
  fullJapanese: string;
  highlightWord: string;
};

export type PatternDrill = {
  patternTemplate: string;
  patternMeaningJa: string;
  tipJa: string;
  items: PatternDrillSlot[];
};

const BUILTIN_PATTERN_DRILLS: Record<string, Omit<PatternDrill, 'items'> & {
  slots: Array<[string, string, string]>;
}> = {
  'cafe-order': {
    patternTemplate: 'Could I switch to ___?',
    patternMeaningJa: '___ に変更できますか？',
    tipJa: '「Could I switch to」をひと息で出し、後ろの単語だけリズムよく入れ替えましょう。',
    slots: [
      ['オーツミルク', 'oat milk', 'オーツミルクに変更できますか？'],
      ['豆乳', 'soy milk', '豆乳に変更できますか？'],
      ['アイス', 'iced', 'アイスに変更できますか？'],
      ['デカフェ', 'decaf', 'デカフェに変更できますか？'],
      ['大きいサイズ', 'a large', '大きいサイズに変更できますか？'],
    ],
  },
  'asking-directions': {
    patternTemplate: 'How do I get to ___?',
    patternMeaningJa: '___ へはどう行けばいいですか？',
    tipJa: '「How do I」を軽くつなげ、目的地だけ少し高めに言うと自然に通じます。',
    slots: [
      ['最寄り駅', 'the nearest station', '最寄り駅へはどう行けばいいですか？'],
      ['このカフェ', 'this cafe', 'このカフェへはどう行けばいいですか？'],
      ['バス停', 'the bus stop', 'バス停へはどう行けばいいですか？'],
      ['市役所', 'city hall', '市役所へはどう行けばいいですか？'],
      ['空港', 'the airport', '空港へはどう行けばいいですか？'],
    ],
  },
  'restaurant-dining': {
    patternTemplate: 'Could I get ___, please?',
    patternMeaningJa: '___ をいただけますか？',
    tipJa: '注文でも追加のお願いでも毎日使える万能パターンです。',
    slots: [
      ['お水1杯', 'a glass of water', 'お水を1杯いただけますか？'],
      ['おすすめ料理', 'the daily special', '今日のおすすめをいただけますか？'],
      ['取り皿', 'an extra plate', '取り皿をいただけますか？'],
      ['お会計', 'the check', 'お会計をお願いできますか？'],
      ['メニュー', 'a menu', 'メニューをいただけますか？'],
    ],
  },
  'airport-hotel': {
    patternTemplate: 'Could I have ___?',
    patternMeaningJa: '___ を用意してもらえますか？',
    tipJa: '「Could I」を柔らかくつなげるとホテルでとても丁寧な印象になります。',
    slots: [
      ['静かな部屋', 'a quiet room', '静かな部屋にしてもらえますか？'],
      ['タオルをもう1枚', 'an extra towel', 'タオルをもう1枚いただけますか？'],
      ['Wi-Fiのパスワード', 'the Wi-Fi password', 'Wi-Fiのパスワードをいただけますか？'],
      ['レイトチェックアウト', 'a late checkout', 'レイトチェックアウトはできますか？'],
      ['モーニングコール', 'a wake-up call', 'モーニングコールをお願いできますか？'],
    ],
  },
  'work-standup': {
    patternTemplate: 'I am working on ___.',
    patternMeaningJa: '今は ___ に取り組んでいます。',
    tipJa: '朝会の定番フレーズ。「working on」をひと塊で口に出して慣れましょう。',
    slots: [
      ['バグ修正', 'the bug fix', 'バグ修正に取り組んでいます。'],
      ['ログイン画面', 'the login screen', 'ログイン画面に取り組んでいます。'],
      ['テスト作成', 'the unit tests', 'テスト作成に取り組んでいます。'],
      ['設計レビュー', 'the design review', '設計レビューに取り組んでいます。'],
      ['リリース準備', 'the release prep', 'リリース準備に取り組んでいます。'],
    ],
  },
  'meeting-scheduling': {
    patternTemplate: 'Would ___ work for you?',
    patternMeaningJa: '___ のご都合はいかがですか？',
    tipJa: '「Is ... okay?」よりビジネスらしく自然な日程提案の型です。',
    slots: [
      ['明日の午後', 'tomorrow afternoon', '明日の午後はご都合いかがですか？'],
      ['木曜の午前', 'Thursday morning', '木曜の午前はご都合いかがですか？'],
      ['来週の月曜', 'next Monday', '来週の月曜はご都合いかがですか？'],
      ['午後3時', '3 p.m.', '午後3時はご都合いかがですか？'],
      ['15分の打ち合わせ', 'a quick 15-minute chat', '15分の打ち合わせはいかがでしょうか？'],
    ],
  },
  'airport-immigration': {
    patternTemplate: 'I am here for ___.',
    patternMeaningJa: '___ のために来ました。',
    tipJa: '入国審査で迷わず即答できるように、5パターンをテンポよく言ってみましょう。',
    slots: [
      ['観光', 'sightseeing', '観光のために来ました。'],
      ['5日間', 'five days', '5日間の滞在で来ました。'],
      ['出張', 'a business trip', '出張のために来ました。'],
      ['友人訪問', 'visiting a friend', '友人に会いに来ました。'],
      ['乗り継ぎ', 'a connecting flight', '乗り継ぎのために来ました。'],
    ],
  },
  'shopping-souvenirs': {
    patternTemplate: 'Do you have this in ___?',
    patternMeaningJa: 'これの ___ はありますか？',
    tipJa: '試着や色違い・サイズ違いを確認するときの最強フレーズです。',
    slots: [
      ['Mサイズ', 'medium', 'これのMサイズはありますか？'],
      ['Lサイズ', 'large', 'これのLサイズはありますか？'],
      ['黒', 'black', 'これの黒はありますか？'],
      ['別の色', 'another color', 'これの別の色はありますか？'],
      ['もっと小さいサイズ', 'a smaller size', 'これのもっと小さいサイズはありますか？'],
    ],
  },
  'casual-smalltalk': {
    patternTemplate: 'I just want to ___.',
    patternMeaningJa: 'ただ ___ したいんです。',
    tipJa: '週末の予定や気分を気楽に話すときによく使う口語パターンです。',
    slots: [
      ['家でのんびりする', 'relax at home', '家でゆっくり過ごしたいんです。'],
      ['映画を観る', 'watch a movie', '映画を観たいんです。'],
      ['おいしいラーメンを食べる', 'grab good ramen', 'おいしいラーメンを食べたいんです。'],
      ['少し散歩する', 'go for a walk', '少し散歩したいんです。'],
      ['早めに寝る', 'get some sleep', '少し早めに寝たいんです。'],
    ],
  },
  'business-intro': {
    patternTemplate: 'I focus on ___.',
    patternMeaningJa: '私は ___ を担当しています。',
    tipJa: '自己紹介では「I work on / I focus on」を覚えるとすっきり伝わります。',
    slots: [
      ['プロダクト開発', 'product development', 'プロダクト開発を担当しています。'],
      ['データ分析', 'data analysis', 'データ分析を担当しています。'],
      ['お客様サポート', 'customer support', 'お客様サポートを担当しています。'],
      ['UIデザイン', 'UI design', 'UIデザインを担当しています。'],
      ['品質改善', 'quality improvement', '品質改善を担当しています。'],
    ],
  },
  'taxi-transit': {
    patternTemplate: 'Could you drop me off at ___?',
    patternMeaningJa: '___ で降ろしてもらえますか？',
    tipJa: '「drop me off」をひと塊で覚えるとタクシー移動が一気に楽になります。',
    slots: [
      ['このホテル', 'this hotel', 'このホテルで降ろしてもらえますか？'],
      ['駅の入口', 'the station entrance', '駅の入口で降ろしてもらえますか？'],
      ['次の角', 'the next corner', '次の角で降ろしてもらえますか？'],
      ['博物館の前', 'the museum', '博物館の前で降ろしてもらえますか？'],
      ['ターミナル2', 'Terminal 2', 'ターミナル2で降ろしてもらえますか？'],
    ],
  },
  'travel-trouble': {
    patternTemplate: 'Could someone check ___?',
    patternMeaningJa: '___ を確認してもらえますか？',
    tipJa: '困ったときは理由を長く説明せず「Could someone check ...?」でOKです。',
    slots: [
      ['エアコン', 'the air conditioner', 'エアコンを確認してもらえますか？'],
      ['シャワー', 'the shower', 'シャワーを確認してもらえますか？'],
      ['部屋の鍵', 'the room key', '部屋の鍵を確認してもらえますか？'],
      ['Wi-Fi', 'the Wi-Fi', 'Wi-Fiを確認してもらえますか？'],
      ['照明', 'the light', '照明を確認してもらえますか？'],
    ],
  },
  'feedback-discussion': {
    patternTemplate: 'Maybe we could ___.',
    patternMeaningJa: '___ してみるのもよいかもしれません。',
    tipJa: '強すぎず建設的に提案できる、英語レビューの定番クッション表現です。',
    slots: [
      ['少しシンプルにする', 'simplify it a bit', '少しシンプルにしてみるのも良いかもしれません。'],
      ['もう一度試す', 'test it again', 'もう一度試してみるのも良いかもしれません。'],
      ['順番を入れ替える', 'switch the order', '順番を入れ替えてみるのも良いかもしれません。'],
      ['明日また話す', 'revisit it tomorrow', '明日また話してみるのも良いかもしれません。'],
      ['例を1つ足す', 'add one example', '例を1つ足してみるのも良いかもしれません。'],
    ],
  },
  'job-interview': {
    patternTemplate: 'I am good at ___.',
    patternMeaningJa: '私は ___ が得意です。',
    tipJa: '面接では結論を短く言い切ってから具体例を1つ足すと説得力が出ます。',
    slots: [
      ['課題解決', 'solving problems', '私は課題解決が得意です。'],
      ['チーム連携', 'working in a team', '私はチームで協力するのが得意です。'],
      ['新しい技術習得', 'learning fast', '私は素早く学ぶのが得意です。'],
      ['整理・優先付け', 'staying organized', '私は整理して進めるのが得意です。'],
      ['丁寧な説明', 'explaining clearly', '私は分かりやすく説明するのが得意です。'],
    ],
  },
};

const CATEGORY_FALLBACK_DRILLS: Record<
  Scenario['category'],
  Omit<PatternDrill, 'items'> & { slots: Array<[string, string, string]> }
> = {
  daily: {
    patternTemplate: 'Excuse me, could I get ___?',
    patternMeaningJa: 'すみません、___ をいただけますか？',
    tipJa: '日常のあらゆる場面で使える定番の切り出し表現です。',
    slots: [
      ['少しだけ助け', 'some help', 'すみません、少し手伝っていただけますか？'],
      ['詳細の説明', 'more details', 'すみません、もう少し詳しく教えていただけますか？'],
      ['1つ確認', 'a quick check', 'すみません、1点確認していただけますか？'],
      ['時間', 'a minute', 'すみません、少しお時間いただけますか？'],
      ['おすすめ', 'a recommendation', 'すみません、おすすめを教えていただけますか？'],
    ],
  },
  travel: {
    patternTemplate: 'How long does it take to ___?',
    patternMeaningJa: '___ までどのくらいかかりますか？',
    tipJa: '旅行中の時間確認は「How long does it take」でほぼ解決できます。',
    slots: [
      ['歩いて行く', 'walk there', 'そこまで歩いてどのくらいかかりますか？'],
      ['空港に着く', 'get to the airport', '空港までどのくらいかかりますか？'],
      ['ホテルに着く', 'reach the hotel', 'ホテルまでどのくらいかかりますか？'],
      ['準備が整う', 'get it ready', '準備にどのくらいかかりますか？'],
      ['修理が終わる', 'fix it', '修理にどのくらいかかりますか？'],
    ],
  },
  business: {
    patternTemplate: 'Could we discuss ___?',
    patternMeaningJa: '___ について相談できますか？',
    tipJa: '会議やチャットの冒頭で話題を切り出すときの便利な型です。',
    slots: [
      ['スケジュール', 'the schedule', 'スケジュールについて相談できますか？'],
      ['納期', 'the deadline', '納期について相談できますか？'],
      ['次のステップ', 'the next steps', '次のステップについて相談できますか？'],
      ['優先順位', 'the priorities', '優先順位について相談できますか？'],
      ['この提案', 'this proposal', 'この提案について相談できますか？'],
    ],
  },
  freetalk: {
    patternTemplate: 'What I like most is ___.',
    patternMeaningJa: '一番好きなのは ___ です。',
    tipJa: '感想を少し長くしたいときの最強フレームです。',
    slots: [
      ['雰囲気', 'the atmosphere', '一番好きなのは雰囲気です。'],
      ['音楽', 'the music', '一番好きなのは音楽です。'],
      ['ストーリー', 'the story', '一番好きなのはストーリーです。'],
      ['食べ物', 'the food', '一番好きなのは食べ物です。'],
      ['景色', 'the view', '一番好きなのは景色です。'],
    ],
  },
};

export function buildPatternDrillForScenario(scenario: Scenario): PatternDrill {
  const def = BUILTIN_PATTERN_DRILLS[scenario.id] ?? CATEGORY_FALLBACK_DRILLS[scenario.category];
  return {
    patternTemplate: def.patternTemplate,
    patternMeaningJa: def.patternMeaningJa,
    tipJa: def.tipJa,
    items: def.slots.map(([slotJa, highlightWord, fullJapanese], idx) => ({
      id: `${scenario.id}-pd-${idx + 1}`,
      slotJa,
      highlightWord,
      fullEnglish: def.patternTemplate.replace('___', highlightWord),
      fullJapanese,
    })),
  };
}
