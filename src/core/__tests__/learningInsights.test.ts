import { describe, expect, it } from 'vitest';
import { PRONUNCIATION_DRILL_PREFIX } from '../analytics/analytics';
import {
  buildLocalLearningInsights,
  createPhraseFromInsight,
  normalizeLearningInsights,
  selectSessionsForInsights,
} from '../analytics/learningInsights';
import { DemoConversationClient } from '../gemini/demoClient';
import { upsertPhrase } from '../phrasebook/phrasebook';
import type { PhraseItem, SessionRecord } from '../types';

function makeSession(overrides: Partial<SessionRecord>): SessionRecord {
  return {
    id: overrides.id ?? 's-1',
    scenarioId: overrides.scenarioId ?? 'cafe-order',
    scenarioTitleJa: overrides.scenarioTitleJa ?? 'カフェでカスタマイズ注文',
    category: overrides.category ?? 'daily',
    level: overrides.level ?? 'beginner',
    startedAt: overrides.startedAt ?? 1_760_000_000_000,
    endedAt: overrides.endedAt ?? 1_760_000_060_000,
    messages: overrides.messages ?? [],
    userTurnCount: overrides.userTurnCount ?? 2,
    coachHelpCount: overrides.coachHelpCount ?? 0,
    savedPhraseCount: overrides.savedPhraseCount ?? 0,
  };
}

describe('Learning insights from history (Phase 6-3)', () => {
  it('selectSessionsForInsights prioritizes freetalk sessions and excludes pronunciation drills', () => {
    const drill = makeSession({
      id: 'drill-1',
      scenarioId: `${PRONUNCIATION_DRILL_PREFIX}TH の音`,
      endedAt: 9000,
      messages: [{ id: 'm1', sender: 'user', text: 'think', timestamp: 9000, mode: 'roleplay' }],
    });
    const dailyNew = makeSession({
      id: 'daily-new',
      category: 'daily',
      endedAt: 8000,
      messages: [{ id: 'm2', sender: 'user', text: 'hi', timestamp: 8000, mode: 'roleplay' }],
    });
    const freetalkOld = makeSession({
      id: 'ft-old',
      category: 'freetalk',
      endedAt: 5000,
      messages: [{ id: 'm3', sender: 'user', text: 'movies', timestamp: 5000, mode: 'roleplay' }],
    });

    const selected = selectSessionsForInsights([drill, dailyNew, freetalkOld], 5);
    expect(selected.map((s) => s.id)).toEqual(['ft-old', 'daily-new']);
  });

  it('extracts unsaved grammar/coach upgrades and skips already-saved phrases', () => {
    const savedPhrase: PhraseItem = {
      id: 'saved-1',
      english: 'I am really into sci-fi movies lately.',
      japanese: '最近SF映画にハマっています。',
      nuanceNote: '',
      scenarioId: 'ft-1',
      scenarioTitleJa: '映画の雑談',
      source: 'coach',
      createdAt: 1000,
      lastReviewedAt: null,
      nextReviewAt: 1000,
      reviewCount: 0,
      masteryLevel: 0,
    };

    const session = makeSession({
      id: 'ft-1',
      category: 'freetalk',
      scenarioTitleJa: '映画の雑談',
      coachHelpCount: 2,
      messages: [
        {
          id: 'm1',
          sender: 'user',
          text: 'I like sci-fi movie very much.',
          timestamp: 1000,
          mode: 'roleplay',
          grammarFeedback: {
            original: 'I like sci-fi movie very much.',
            corrected: 'I like sci-fi movies very much.',
            naturalAlternative: 'I am really into sci-fi movies lately.',
            explanationJa: 'be into で自然なハマり具合が出せます。',
            isGreat: false,
          },
        },
        {
          id: 'm2',
          sender: 'coach',
          text: 'おすすめ表現',
          timestamp: 2000,
          mode: 'coach',
          coachAdvice: {
            simpleOption: { english: 'The ending was great.', japaneseNote: '結末が良かったです。' },
            naturalOption: {
              english: 'The ending totally blew me away.',
              japaneseNote: '結末にすごく驚かされました。',
            },
            explanation: '感想を強く伝えたいときに便利です。',
            repeatPrompt: '真似して言ってみましょう。',
          },
        },
      ],
    });

    const result = buildLocalLearningInsights({
      sessions: [session],
      existingPhrases: [savedPhrase],
      pronunciationHotspots: [
        {
          label: 'TH の音',
          count: 3,
          sampleWords: ['think', 'three'],
          tipJa: '舌を歯に軽く触れます。',
        },
      ],
    });

    expect(result.source).toBe('local');
    expect(result.analyzedSessionCount).toBe(1);
    expect(result.expressionTips).toHaveLength(1);
    expect(result.expressionTips[0].upgradedEnglish).toBe('The ending totally blew me away.');
    expect(result.roleplayIdeas.length).toBeGreaterThanOrEqual(1);
    expect(result.roleplayIdeas[0].category).toBe('freetalk');
  });

  it('normalizes AI insights JSON, deduplicates existing phrases, and falls back safely', () => {
    const session = makeSession({
      id: 's-norm',
      category: 'freetalk',
      messages: [
        {
          id: 'm1',
          sender: 'user',
          text: 'I want to talk about travel.',
          timestamp: 1000,
          mode: 'roleplay',
          grammarFeedback: {
            original: 'I want go Kyoto.',
            corrected: 'I want to go to Kyoto.',
            naturalAlternative: "I'm hoping to visit Kyoto soon.",
            explanationJa: 'hoping to で自然な願望になります。',
            isGreat: false,
          },
        },
      ],
    });

    const existing: PhraseItem = {
      id: 'ex-1',
      english: 'Duplicate Phrase.',
      japanese: '重複',
      nuanceNote: '',
      scenarioId: 'x',
      scenarioTitleJa: 'x',
      source: 'manual',
      createdAt: 1,
      lastReviewedAt: null,
      nextReviewAt: 1,
      reviewCount: 0,
      masteryLevel: 0,
    };

    const normalized = normalizeLearningInsights(
      {
        summaryJa: '良いペースです！',
        expressionTips: [
          {
            originalExcerpt: 'dup',
            upgradedEnglish: 'duplicate phrase.',
            japanese: '重複',
            reasonJa: 'スキップされるべき',
            sourceScenarioTitleJa: 'テスト',
          },
          {
            originalExcerpt: 'I want go Kyoto.',
            upgradedEnglish: "I'd love to check out Kyoto next spring.",
            japanese: '来春に京都へ行ってみたいです。',
            reasonJa: '旅行の予定を自然に伝えられます。',
            sourceScenarioTitleJa: '旅行雑談',
          },
        ],
        roleplayIdeas: [
          {
            titleJa: '京都旅行の計画を話す',
            promptJa: '友達に来春の京都旅行プランを相談するフリートーク',
            reasonJa: '旅行の話題をさらに広げられます。',
            category: 'travel',
            level: 'beginner',
          },
        ],
      },
      { sessions: [session], existingPhrases: [existing] },
      'ai'
    );

    expect(normalized.source).toBe('ai');
    expect(normalized.expressionTips).toHaveLength(1);
    expect(normalized.expressionTips[0].upgradedEnglish).toContain('Kyoto');
    expect(normalized.roleplayIdeas).toHaveLength(1);

    // Malformed payload falls back cleanly to local insights.
    const fallback = normalizeLearningInsights(
      null,
      { sessions: [session], existingPhrases: [] },
      'ai'
    );
    expect(fallback.expressionTips[0].upgradedEnglish).toBe("I'm hoping to visit Kyoto soon.");
  });

  it('converts insight tips to PhraseItem compatible with upsertPhrase and works via DemoConversationClient', async () => {
    const client = new DemoConversationClient();
    const res = await client.generateLearningInsights({
      sessions: [],
      existingPhrases: [],
    });
    expect(res.source).toBe('local');
    expect(res.analyzedSessionCount).toBe(0);

    const phrase = createPhraseFromInsight({
      id: 't1',
      originalExcerpt: 'I want go there.',
      upgradedEnglish: "I'd love to go there.",
      japanese: 'そこに行ってみたいです。',
      reasonJa: '丁寧で自然な言い回しです。',
      sourceScenarioTitleJa: 'フリートーク',
    });
    const upserted = upsertPhrase([], phrase);
    expect(upserted.isNew).toBe(true);
    expect(upserted.saved.source).toBe('feedback');
  });
});
