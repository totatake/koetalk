import { computeStudyAnalytics } from '../analytics/analytics';
import { calculateRetrievability } from '../phrasebook/fsrs';
import { selectQuickReviewQueue } from '../phrasebook/phrasebook';
import type { PhraseItem, SessionRecord } from '../types';

export type AdaptiveLearnerContext = {
  duePhrases: Array<{ english: string; japanese: string; retrievabilityPct: number }>;
  pronunciationFocus: Array<{ label: string; sampleWords: string[]; tipJa: string }>;
};

export function buildAdaptiveContext(
  phrases: PhraseItem[],
  sessions: SessionRecord[],
  now = Date.now()
): AdaptiveLearnerContext {
  const dueQueue = selectQuickReviewQueue(phrases, now, 2);
  const duePhrases = dueQueue.map((item) => ({
    english: item.english,
    japanese: item.japanese,
    retrievabilityPct: Math.round(calculateRetrievability(item, now) * 100),
  }));

  const analytics = computeStudyAnalytics(sessions, phrases, now);
  const pronunciationFocus = analytics.pronunciationHotspots.slice(0, 2).map((spot) => ({
    label: spot.label,
    sampleWords: spot.sampleWords.slice(0, 3),
    tipJa: spot.tipJa,
  }));

  return {
    duePhrases,
    pronunciationFocus,
  };
}

export function formatAdaptivePromptHint(context?: AdaptiveLearnerContext | null): string {
  if (!context) return '';
  const sections: string[] = [];

  if (context.duePhrases.length > 0) {
    const phraseList = context.duePhrases
      .map((p) => `"${p.english}" (${p.japanese}, est. retention ${p.retrievabilityPct}%)`)
      .join('; ');
    sections.push(
      `Personalization (due FSRS phrases to gently encourage ONLY when natural in this scene — never force awkwardly): ${phraseList}.`
    );
  }

  if (context.pronunciationFocus.length > 0) {
    const focusList = context.pronunciationFocus
      .map((f) => {
        const samples = f.sampleWords.length > 0 ? ` e.g. ${f.sampleWords.join(', ')}` : '';
        return `${f.label}${samples}`;
      })
      .join('; ');
    sections.push(
      `Learner's recurring pronunciation focus areas (when evaluating English audio, notice and kindly coach these sounds if they appear): ${focusList}.`
    );
  }

  return sections.join('\n');
}
