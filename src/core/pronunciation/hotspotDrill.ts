import {
  classifyPronunciationHotspot,
  PRONUNCIATION_DRILL_PREFIX,
  type PronunciationHotspot,
} from '../analytics/analytics';
import type { ChatMessage, PronunciationFeedback, SessionRecord } from '../types';

export type PronunciationDrillItem = {
  id: string;
  english: string;
  japanese: string;
  focusWord: string;
  tipJa: string;
  fromHistory?: boolean;
};

export type PronunciationDrillSet = {
  hotspotLabel: string;
  summaryTipJa: string;
  items: PronunciationDrillItem[];
};

export const STARTER_PRONUNCIATION_HOTSPOTS: PronunciationHotspot[] = [
  {
    label: 'TH の音',
    count: 0,
    sampleWords: ['think', 'three', 'this'],
    tipJa: '舌先を上の歯のすぐ裏〜歯と歯の間に軽く触れて、息をそっと抜くと自然な TH になります。',
  },
  {
    label: 'R / L の区別',
    count: 0,
    sampleWords: ['right', 'light', 'really'],
    tipJa: 'L は舌先を上の歯茎につけて発音し、R は舌をどこにもつけず少し丸めて喉の奥から響かせます。',
  },
];

type BankItem = Omit<PronunciationDrillItem, 'id' | 'fromHistory'>;

const HOTSPOT_BANK: Record<string, { tipJa: string; items: BankItem[] }> = {
  'TH の音': {
    tipJa: '舌先を上の歯と下の歯の間に軽く当て、s / z ではなく息を通す意識で発音します。',
    items: [
      {
        english: 'I think this is the right path.',
        japanese: 'これが正しい道だと思います。',
        focusWord: 'think',
        tipJa: 'think / this / the のすべてで舌先を歯に軽く触れて息を抜きます。',
      },
      {
        english: 'Thank you for those three ideas.',
        japanese: 'その3つのアイデアをありがとうございます。',
        focusWord: 'three',
        tipJa: 'three を「スリー」と言わず、舌先を歯に触れて th → r へつなげます。',
      },
      {
        english: 'Is that better than the other one?',
        japanese: 'それはもう一方より良いですか？',
        focusWord: 'other',
        tipJa: 'that / than / the / other の有声 TH は、歯に触れたまま声を軽く振動させます。',
      },
      {
        english: 'Both of them work with this app.',
        japanese: 'どちらもこのアプリで動きます。',
        focusWord: 'Both',
        tipJa: '語末の both / with でも舌先を軽く歯に添えて息で終えるとクリアになります。',
      },
    ],
  },
  'R / L の区別': {
    tipJa: 'L は舌先を上の歯茎にしっかり当て、R は舌先をどこにも触れず丸めて響かせます。',
    items: [
      {
        english: 'Turn right at the green light.',
        japanese: '緑の信号で右に曲がってください。',
        focusWord: 'right',
        tipJa: 'right は舌をつけずに小さく丸め、light は舌先を歯の裏の歯茎に当てます。',
      },
      {
        english: 'I would really like to learn more.',
        japanese: 'もっと学んでみたいです。',
        focusWord: 'really',
        tipJa: 'really の r は舌を浮かせ、途中の l で一度だけ歯茎に軽く触れます。',
      },
      {
        english: 'Please read the long list aloud.',
        japanese: '長いリストを声に出して読んでください。',
        focusWord: 'list',
        tipJa: 'read（R）と long / list（L）の舌のスタート位置を大げさなくらい分けます。',
      },
      {
        english: 'That looks like a great plan.',
        japanese: 'それは素晴らしい計画に見えます。',
        focusWord: 'great',
        tipJa: 'great の gr で舌が歯茎につかないよう意識し、plan の l は舌先を上げます。',
      },
    ],
  },
  'V / B の区別': {
    tipJa: 'V は上の歯を下の唇に軽く当てて震わせ、B は上下の唇を閉じて弾きます。',
    items: [
      {
        english: 'We have a very busy schedule.',
        japanese: 'とても忙しいスケジュールです。',
        focusWord: 'very',
        tipJa: 'very は上の歯を下唇に軽く当てて息と声を出し、busy は唇を閉じて始めます。',
      },
      {
        english: 'This is the best coffee I have ever had.',
        japanese: 'これまでで一番おいしいコーヒーです。',
        focusWord: 'ever',
        tipJa: 'have / ever の V で下唇を軽く震わせ、best の B と聞き分けやすくします。',
      },
      {
        english: 'Could you save a table near the bar?',
        japanese: 'カウンター近くの席を取っておいてもらえますか？',
        focusWord: 'save',
        tipJa: '語末の save は唇を閉じず、歯と下唇の間から空気を漏らして終えます。',
      },
      {
        english: 'I love visiting vibrant cities.',
        japanese: '活気ある街を訪れるのが大好きです。',
        focusWord: 'visiting',
        tipJa: 'love / visiting / vibrant の V を連続させても唇を閉じきらないのがコツです。',
      },
    ],
  },
  'F / H の区別': {
    tipJa: 'F は上の歯を下唇に軽く当てて息を吹き出し、H は唇を触れず喉の奥から息を出します。',
    items: [
      {
        english: 'Five friends had hot coffee here.',
        japanese: '5人の友達がここでホットコーヒーを飲みました。',
        focusWord: 'coffee',
        tipJa: 'Five / friends / coffee は下唇に上の歯を当て、had / hot / here は口を開けて息を出します。',
      },
      {
        english: 'I feel happy to finish early.',
        japanese: '早く終えられてうれしいです。',
        focusWord: 'feel',
        tipJa: 'feel / finish の F は摩擦音を意識し、happy の H は軽く息を吐くだけです。',
      },
      {
        english: 'Please hold on for a few minutes.',
        japanese: '数分ほどお待ちください。',
        focusWord: 'few',
        tipJa: 'hold（H）と for / few（F）の口の形を切り替えると伝わりやすくなります。',
      },
      {
        english: 'That food is fresh and healthy.',
        japanese: 'その料理は新鮮で健康的です。',
        focusWord: 'fresh',
        tipJa: 'food / fresh は下唇に軽く息を当て、healthy は顎を楽にして発音します。',
      },
    ],
  },
  '音の連結': {
    tipJa: '語末の子音と次の語の母音を止めずにひと息でつなげると、自然な英語リズムになります。',
    items: [
      {
        english: 'Pick it up when you get a chance.',
        japanese: '時間があるときに受け取ってください。',
        focusWord: 'Pick it up',
        tipJa: 'Pick-it-up を「ピッ・キ・タップ」のようにひと続きで滑らかにつなげます。',
      },
      {
        english: 'Could I have a cup of tea?',
        japanese: '紅茶を1杯いただけますか？',
        focusWord: 'cup of',
        tipJa: 'Could-I、have-a、cup-of を止めずに軽くつなげて発音します。',
      },
      {
        english: 'Check it out and let me know.',
        japanese: 'チェックして私に教えてください。',
        focusWord: 'Check it out',
        tipJa: 'Check-it-out は「チェキタウト」のように子音と母音を連結させます。',
      },
      {
        english: 'I am looking forward to seeing you.',
        japanese: 'お会いできるのを楽しみにしています。',
        focusWord: 'forward to',
        tipJa: 'forward と to の t/d が重なるので、ひと息で軽く弾くように進みます。',
      },
    ],
  },
  '語尾・母音の長さ': {
    tipJa: '日本語のように余計な母音（-to / -ku / -su）を足さず、子音は息や口の形だけで短く止めます。',
    items: [
      {
        english: 'Take a seat and read the note.',
        japanese: '席に座ってメモを読んでください。',
        focusWord: 'seat',
        tipJa: 'seat（長い ee）と語末の t を「シートゥ」にせず、軽く止めて終えます。',
      },
      {
        english: 'I need a short break right now.',
        japanese: '今すぐ短い休憩が必要です。',
        focusWord: 'break',
        tipJa: 'need / break の語末に母音を足さず、k と d の息でシャープに止めます。',
      },
      {
        english: 'This bag is big and light.',
        japanese: 'このカバンは大きくて軽いです。',
        focusWord: 'bag',
        tipJa: 'bag / big は「グ」と言わず、喉の奥で軽く止める意識にします。',
      },
      {
        english: 'Good job on keeping it crisp.',
        japanese: '歯切れよく言えました、いい感じです。',
        focusWord: 'crisp',
        tipJa: 'job の b や crisp の p で口を閉じた瞬間に音を切ります。',
      },
    ],
  },
  '強勢・リズム': {
    tipJa: '内容語（名詞・動詞・形容詞）を強く長めに、機能語（to / a / the / of）を軽く短く読みます。',
    items: [
      {
        english: 'I want to talk about our next project.',
        japanese: '次のプロジェクトについて話したいです。',
        focusWord: 'project',
        tipJa: 'WANT / TALK / NEXT / PROJECT を強め、to / about / our を軽く流します。',
      },
      {
        english: 'Could you tell me how to get there?',
        japanese: 'そこへの行き方を教えていただけますか？',
        focusWord: 'TELL',
        tipJa: 'TELL と GET、THERE に山を作り、文全体にリズムの波を作ります。',
      },
      {
        english: 'We are planning a quick meeting tomorrow.',
        japanese: '明日、短い打ち合わせを予定しています。',
        focusWord: 'tomorrow',
        tipJa: 'tomorrow は to-MOR-row と2拍目をはっきり高く長く発音します。',
      },
      {
        english: 'Thank you for making time today.',
        japanese: '今日は時間を作ってくれてありがとう。',
        focusWord: 'today',
        tipJa: 'THANK / MAK-ing / TIME / to-DAY の強拍を意識すると自然に聞こえます。',
      },
    ],
  },
};

function isUsableEnglishSentence(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned) return false;
  // Require mostly ASCII/English characters and avoid single-word or essay-length text.
  if (/[\u3040-\u30ff\u4e00-\u9faf]/.test(cleaned)) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  return words.length >= 3 && words.length <= 18;
}

function normalizeSentenceKey(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function buildPronunciationDrill(
  hotspot: PronunciationHotspot,
  sessions: SessionRecord[]
): PronunciationDrillSet {
  const sampleSet = new Set(
    hotspot.sampleWords.map((w) => w.trim().toLowerCase()).filter(Boolean)
  );
  const labelLower = hotspot.label.trim().toLowerCase();

  const seenKeys = new Set<string>();
  const historyItems: PronunciationDrillItem[] = [];

  const regularSessions = [...sessions]
    .filter((s) => !s.scenarioId.startsWith(PRONUNCIATION_DRILL_PREFIX))
    .sort((a, b) => b.endedAt - a.endedAt);

  outer: for (const session of regularSessions) {
    for (let i = session.messages.length - 1; i >= 0; i -= 1) {
      const msg = session.messages[i];
      if (msg.sender !== 'user') continue;
      const issues = msg.pronunciationFeedback?.issues ?? [];
      if (issues.length === 0) continue;

      const matchedIssue = issues.find((issue) => {
        const classified = classifyPronunciationHotspot(issue.word, issue.tipJa);
        if (classified === hotspot.label) return true;
        const wordLower = issue.word.trim().toLowerCase();
        return (
          (wordLower.length > 0 && sampleSet.has(wordLower)) ||
          (labelLower.length > 0 && wordLower === labelLower)
        );
      });
      if (!matchedIssue) continue;

      const candidate =
        msg.grammarFeedback?.corrected && isUsableEnglishSentence(msg.grammarFeedback.corrected)
          ? msg.grammarFeedback.corrected.trim()
          : msg.text.trim();
      if (!isUsableEnglishSentence(candidate)) continue;

      const key = normalizeSentenceKey(candidate);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);

      historyItems.push({
        id: `drill-hist-${historyItems.length + 1}`,
        english: candidate,
        japanese: `過去の会話（${session.scenarioTitleJa}）でつまずいた表現`,
        focusWord: matchedIssue.word.trim() || hotspot.sampleWords[0] || hotspot.label,
        tipJa: matchedIssue.tipJa.trim() || hotspot.tipJa,
        fromHistory: true,
      });

      if (historyItems.length >= 2) break outer;
    }
  }

  const bankEntry = HOTSPOT_BANK[hotspot.label];
  const fallbackWord = (hotspot.sampleWords[0] || hotspot.label || 'this word').trim();
  const bankItems: BankItem[] = bankEntry
    ? bankEntry.items
    : [
        {
          english: `Could you say ${fallbackWord} once more slowly?`,
          japanese: `「${fallbackWord}」をもう一度ゆっくり言ってもらえますか？`,
          focusWord: fallbackWord,
          tipJa: hotspot.tipJa || `「${fallbackWord}」の母音と子音をひとつずつ丁寧に区切って練習します。`,
        },
        {
          english: `I want to practice saying ${fallbackWord} clearly.`,
          japanese: `「${fallbackWord}」をはっきり発音する練習をしたいです。`,
          focusWord: fallbackWord,
          tipJa: 'お手本を 0.75x で聞いてから、同じ強勢の位置で真似してみましょう。',
        },
        {
          english: `Let me try ${fallbackWord} again with a calm pace.`,
          japanese: `落ち着いたペースで「${fallbackWord}」をもう一度試してみます。`,
          focusWord: fallbackWord,
          tipJa: '急がずに息を吐きながら発音すると、子音がくっきり聞こえます。',
        },
        {
          english: 'Please let me know if my pronunciation is clear.',
          japanese: '私の発音が聞き取りやすいか教えてください。',
          focusWord: 'pronunciation',
          tipJa: '語尾の子音を止め、強い音節だけ少し長めに響かせます。',
        },
      ];

  const filledItems: PronunciationDrillItem[] = [...historyItems];
  for (let i = 0; i < bankItems.length && filledItems.length < 4; i += 1) {
    const item = bankItems[i];
    const key = normalizeSentenceKey(item.english);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    filledItems.push({
      id: `drill-bank-${i + 1}`,
      ...item,
      fromHistory: false,
    });
  }

  return {
    hotspotLabel: hotspot.label,
    summaryTipJa: bankEntry?.tipJa || hotspot.tipJa || 'お手本を聞いて、気になる音を重点的に真似してみましょう。',
    items: filledItems,
  };
}

export type DrillAttemptEntry = {
  targetEnglish: string;
  userTranscript: string;
  pronunciationFeedback: PronunciationFeedback;
};

export function createPronunciationDrillSessionRecord(params: {
  hotspotLabel: string;
  startedAt: number;
  endedAt: number;
  attempts: DrillAttemptEntry[];
}): SessionRecord {
  const messages: ChatMessage[] = params.attempts.map((attempt, idx) => ({
    id: `drill-msg-${params.endedAt}-${idx + 1}`,
    sender: 'user',
    text: attempt.userTranscript.trim() || attempt.targetEnglish,
    timestamp: params.endedAt,
    mode: 'roleplay',
    inputKind: 'audio',
    detectedLanguage: 'en',
    pronunciationFeedback: attempt.pronunciationFeedback,
  }));

  return {
    id: `drill-${params.endedAt}-${Math.random().toString(36).slice(2, 7)}`,
    scenarioId: `${PRONUNCIATION_DRILL_PREFIX}${params.hotspotLabel}`,
    scenarioTitleJa: `発音ドリル：${params.hotspotLabel}`,
    category: 'daily',
    level: 'beginner',
    startedAt: params.startedAt,
    endedAt: Math.max(params.startedAt, params.endedAt),
    messages,
    userTurnCount: params.attempts.length,
    coachHelpCount: 0,
    savedPhraseCount: 0,
  };
}
