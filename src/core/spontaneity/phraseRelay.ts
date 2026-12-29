import { getPhraseReviewKind, selectQuickReviewQueue } from '../phrasebook/phrasebook';
import type { PhraseItem, PhraseReviewKind } from '../types';

export type RelayCard = {
  id: string;
  english: string;
  japanese: string;
  simpleAlternative?: string;
  nuanceNote: string;
  reviewKind?: PhraseReviewKind;
  promptEn?: string;
};

export const STARTER_RELAY_PHRASES: RelayCard[] = [
  {
    id: 'relay-starter-1',
    english: 'Could I have a minute?',
    japanese: '今、少しよろしいですか？',
    simpleAlternative: 'Do you have a second?',
    nuanceNote: '話しかけるときの丁寧で万能な切り出しです。',
  },
  {
    id: 'relay-starter-2',
    english: 'Let me double-check that.',
    japanese: '念のため確認させてください。',
    simpleAlternative: 'Let me check.',
    nuanceNote: '返事を焦らず 1 秒稼ぎながら丁寧に対応できます。',
  },
  {
    id: 'relay-starter-3',
    english: 'That sounds great to me.',
    japanese: 'それはいいですね、賛成です。',
    simpleAlternative: 'Sounds good!',
    nuanceNote: '提案に気持ちよく賛同するときの一言です。',
  },
  {
    id: 'relay-starter-4',
    english: 'Could you say that one more time?',
    japanese: 'もう一度言っていただけますか？',
    simpleAlternative: 'One more time, please?',
    nuanceNote: '聞き取れなかったときにすぐ口に出せる反射フレーズです。',
  },
  {
    id: 'relay-starter-5',
    english: 'I will keep you posted.',
    japanese: 'また進捗をお知らせします。',
    simpleAlternative: 'I will let you know.',
    nuanceNote: 'やり取りをスマートに締めくくれる定番表現です。',
  },
];

export function selectRelayQueue(
  phrases: PhraseItem[],
  now = Date.now(),
  limit = 8
): RelayCard[] {
  if (phrases.length === 0 || limit <= 0) return [];

  const prioritized = selectQuickReviewQueue(phrases, now, limit);
  const usedIds = new Set(prioritized.map((p) => p.id));
  const combined = [...prioritized];

  if (combined.length < limit) {
    for (const item of phrases) {
      if (combined.length >= limit) break;
      if (usedIds.has(item.id)) continue;
      combined.push(item);
      usedIds.add(item.id);
    }
  }

  return combined.map((p) => ({
    id: p.id,
    english: p.english,
    japanese: p.japanese,
    simpleAlternative: p.simpleAlternative,
    nuanceNote: p.nuanceNote,
    reviewKind: getPhraseReviewKind(p),
    promptEn: p.promptEn,
  }));
}
