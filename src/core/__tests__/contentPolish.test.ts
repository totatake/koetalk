import { describe, expect, it } from 'vitest';
import {
  MAX_PHRASES_PER_AUDIT,
  applyScenarioPolishProposals,
  normalizePhraseAuditResult,
  normalizeScenarioAuditResult,
  selectPhrasesForAudit,
} from '../maintenance/contentPolish';
import { applyPhraseContentUpdate, markPhrasesAudited } from '../phrasebook/phrasebook';
import { DemoConversationClient } from '../gemini/demoClient';
import type { PhraseItem, Scenario } from '../types';

function makePhrase(overrides: Partial<PhraseItem> & { id: string }): PhraseItem {
  return {
    english: 'Could I have a coffee?',
    japanese: 'コーヒーをいただけますか？',
    nuanceNote: '丁寧な注文表現です。',
    scenarioId: 'cafe-order',
    scenarioTitleJa: 'カフェで注文',
    source: 'coach',
    createdAt: 1000,
    lastReviewedAt: null,
    nextReviewAt: 1000,
    reviewCount: 0,
    masteryLevel: 0,
    ...overrides,
  };
}

function makeCustomScenario(): Scenario {
  return {
    id: 'custom-1',
    titleJa: '納期延長の相談',
    titleEn: 'Extending a Deadline',
    category: 'business',
    level: 'intermediate',
    estimatedMinutes: 4,
    descriptionJa: '会議で納期を延ばしてもらう練習です。',
    aiRole: 'Supportive project manager',
    aiPersonaPrompt: 'Be friendly and practical.',
    openingMessageEn: 'How is the project going today?',
    openingMessageJa: '今日のプロジェクトの進捗はどうですか？',
    initialHints: [
      { english: 'I want to delay deadline two days.', japanese: '納期を2日延ばしたいです。' },
      { english: 'We are almost done.', japanese: 'もうすぐ終わります。' },
    ],
    warmupPhrases: [
      {
        id: 'w-1',
        english: 'Can you give me more time?',
        japanese: 'もう少し時間をくれますか？',
        tipJa: '丁寧さを上げるなら Could を使います。',
      },
      {
        id: 'w-2',
        english: 'I will finish by Friday.',
        japanese: '金曜日までに終えます。',
        tipJa: 'by は期限を表します。',
      },
    ],
    missions: ['納期延長をお願いする', '新しい期限を確認する'],
    isCustom: true,
    createdAt: 5000,
    createdByModel: 'gemini:gemini-3.5-flash-lite',
  };
}

describe('contentPolish core', () => {
  it('prioritizes unreviewed phrases, then other models, then caps batch size at 15', () => {
    const items: PhraseItem[] = [
      makePhrase({
        id: 'same-old',
        createdAt: 900,
        polishedAt: 2000,
        polishedByModel: 'gemini:strong',
      }),
      makePhrase({
        id: 'other-1',
        createdAt: 800,
        polishedAt: 1500,
        polishedByModel: 'gemini:weak',
      }),
      makePhrase({
        id: 'unrev-1',
        createdAt: 100,
      }),
      makePhrase({
        id: 'unrev-2',
        createdAt: 500,
      }),
    ];

    const pendingOnly = selectPhrasesForAudit(items, 'gemini:strong');
    expect(pendingOnly.pendingCount).toBe(3);
    expect(pendingOnly.auditedByCurrentCount).toBe(1);
    expect(pendingOnly.batch.map((p) => p.id)).toEqual(['unrev-2', 'unrev-1', 'other-1']);

    const withAudited = selectPhrasesForAudit(items, 'gemini:strong', {
      includeAlreadyAudited: true,
    });
    expect(withAudited.batch.map((p) => p.id)).toEqual([
      'unrev-2',
      'unrev-1',
      'other-1',
      'same-old',
    ]);

    const twenty = Array.from({ length: 20 }, (_, idx) =>
      makePhrase({ id: `p-${idx}`, createdAt: idx + 1 })
    );
    const capped = selectPhrasesForAudit(twenty, 'gemini:strong');
    expect(capped.batch).toHaveLength(MAX_PHRASES_PER_AUDIT);
    expect(capped.pendingCount).toBe(20);
  });

  it('filters unknown IDs and no-op phrase proposals, sorts high first, and handles reaction promptEn', () => {
    const normal = makePhrase({
      id: 'p-normal',
      english: 'I want to go home.',
      japanese: '家に帰りたいです。',
      nuanceNote: 'そのまま使えます。',
    });
    const unchanged = makePhrase({
      id: 'p-same',
      english: 'Sounds good!',
      japanese: 'いいですね！',
      nuanceNote: '自然です。',
    });
    const reaction = makePhrase({
      id: 'p-react',
      english: 'That sound awesome!',
      japanese: '週末に旅行へ行ったよ。',
      reviewKind: 'reaction',
      promptEn: 'I went on a trip this weekend.',
      nuanceNote: '感想を返す一言。',
    });

    const result = normalizePhraseAuditResult(
      {
        proposals: [
          {
            phraseId: 'unknown-id',
            priority: 'high',
            category: 'grammar_unnatural',
            reasonJa: '無視されるべき',
            english: 'Fixed',
            japanese: '',
            simpleAlternative: '',
            nuanceNote: '',
            promptEn: '',
          },
          {
            phraseId: 'p-same',
            priority: 'high',
            category: 'more_natural',
            reasonJa: '同じ内容なので除外される',
            english: '  Sounds   good! ',
            japanese: '',
            simpleAlternative: '',
            nuanceNote: '',
            promptEn: '',
          },
          {
            phraseId: 'p-normal',
            priority: 'medium',
            category: 'more_natural',
            reasonJa: 'より柔らかい言い方にできます。',
            english: "I'd like to head home.",
            japanese: '',
            simpleAlternative: '',
            nuanceNote: '',
            promptEn: '',
          },
          {
            phraseId: 'p-react',
            priority: 'high',
            category: 'grammar_unnatural',
            reasonJa: '三単現の s が抜けています。',
            english: 'That sounds awesome!',
            japanese: '',
            simpleAlternative: '',
            nuanceNote: '',
            promptEn: 'I went on a trip last weekend.',
          },
        ],
      },
      { phrases: [normal, unchanged, reaction], modelLabel: 'gemini:strong' }
    );

    expect(result.source).toBe('ai');
    expect(result.checkedIds).toEqual(['p-normal', 'p-same', 'p-react']);
    expect(result.proposals).toHaveLength(2);
    expect(result.proposals[0].phraseId).toBe('p-react');
    expect(result.proposals[0].priority).toBe('high');
    expect(result.proposals[0].changedFields).toEqual(['english', 'promptEn']);
    expect(result.proposals[0].after.japanese).toBe('週末に旅行へ行ったよ。');
    expect(result.proposals[1].phraseId).toBe('p-normal');
    expect(result.proposals[1].priority).toBe('medium');
    expect(result.proposals[1].changedFields).toEqual(['english']);
  });

  it('validates scenario field keys, drops no-ops, maps labels, and applies selected edits only', () => {
    const scenario = makeCustomScenario();
    const audit = normalizeScenarioAuditResult(
      {
        proposals: [
          {
            fieldKey: 'hint_9',
            priority: 'high',
            category: 'grammar_unnatural',
            reasonJa: '存在しないキー',
            english: 'X',
            japanese: '',
            tipJa: '',
            text: '',
          },
          {
            fieldKey: 'opening',
            priority: 'medium',
            category: 'more_natural',
            reasonJa: '同じ内容',
            english: 'How is the project going today?',
            japanese: '',
            tipJa: '',
            text: '',
          },
          {
            fieldKey: 'warmup_0',
            priority: 'medium',
            category: 'more_natural',
            reasonJa: '仕事ではより丁寧な切り出しが自然です。',
            english: 'Could we extend the deadline a bit?',
            japanese: '',
            tipJa: 'Could we で角の立たない相談になります。',
            text: '',
          },
          {
            fieldKey: 'hint_0',
            priority: 'high',
            category: 'grammar_unnatural',
            reasonJa: '前置詞と冠詞が抜けています。',
            english: 'Could we push the deadline back by two days?',
            japanese: '納期を2日延ばせますか？',
            tipJa: '',
            text: '',
          },
        ],
      },
      { scenario, modelLabel: 'gemini:strong' }
    );

    expect(audit.proposals).toHaveLength(2);
    expect(audit.proposals[0].fieldKey).toBe('hint_0');
    expect(audit.proposals[0].fieldLabelJa).toBe('返答ヒント 1');
    expect(audit.proposals[1].fieldKey).toBe('warmup_0');
    expect(audit.proposals[1].fieldLabelJa).toBe('事前フレーズ 1');

    const appliedOnlyHigh = applyScenarioPolishProposals(
      scenario,
      audit.proposals,
      [audit.proposals[0].id],
      'gemini:strong',
      9000
    );
    expect(appliedOnlyHigh.appliedCount).toBe(1);
    expect(appliedOnlyHigh.scenario.id).toBe('custom-1');
    expect(appliedOnlyHigh.scenario.createdAt).toBe(5000);
    expect(appliedOnlyHigh.scenario.createdByModel).toBe('gemini:gemini-3.5-flash-lite');
    expect(appliedOnlyHigh.scenario.polishedAt).toBe(9000);
    expect(appliedOnlyHigh.scenario.contentUpdatedAt).toBe(9000);
    expect(appliedOnlyHigh.scenario.initialHints[0].english).toBe(
      'Could we push the deadline back by two days?'
    );
    expect(appliedOnlyHigh.scenario.warmupPhrases[0].id).toBe('w-1');
    expect(appliedOnlyHigh.scenario.warmupPhrases[0].english).toBe('Can you give me more time?');

    const appliedNone = applyScenarioPolishProposals(
      scenario,
      audit.proposals,
      [],
      'gemini:strong',
      9500
    );
    expect(appliedNone.appliedCount).toBe(0);
    expect(appliedNone.scenario.polishedAt).toBe(9500);
    expect(appliedNone.scenario.contentUpdatedAt).toBeUndefined();
  });

  it('preserves FSRS state on phrase update, merges duplicates cleanly, and stamps audit without touching text', () => {
    const target = makePhrase({
      id: 'p-1',
      english: 'I want coffee.',
      japanese: 'コーヒーが欲しい。',
      reviewCount: 4,
      masteryLevel: 2,
      lastReviewedAt: 4000,
      nextReviewAt: 8000,
      fsrs: {
        stability: 12.5,
        difficulty: 4.1,
        elapsedDays: 3,
        scheduledDays: 10,
        reps: 4,
        lapses: 0,
        state: 'review',
      },
    });

    const updated = applyPhraseContentUpdate(
      [target],
      'p-1',
      {
        english: 'Could I get a coffee?',
        polishedAt: 9000,
        polishedByModel: 'gemini:strong',
      },
      9000
    );

    expect(updated.updated?.id).toBe('p-1');
    expect(updated.updated?.english).toBe('Could I get a coffee?');
    expect(updated.updated?.reviewCount).toBe(4);
    expect(updated.updated?.masteryLevel).toBe(2);
    expect(updated.updated?.fsrs?.stability).toBe(12.5);
    expect(updated.updated?.contentUpdatedAt).toBe(9000);
    expect(updated.removedDuplicateId).toBeUndefined();

    const duplicate = makePhrase({
      id: 'p-dup',
      english: 'could i get a coffee?',
      japanese: 'コーヒーもらえますか？',
      createdAt: 500,
      reviewCount: 7,
      masteryLevel: 3,
      lastReviewedAt: 7000,
      nextReviewAt: 15000,
    });
    const mergedDup = applyPhraseContentUpdate(
      [target, duplicate],
      'p-1',
      { english: 'Could I get a coffee?', polishedAt: 9000, polishedByModel: 'gemini:strong' },
      9000
    );
    expect(mergedDup.phrases).toHaveLength(1);
    expect(mergedDup.removedDuplicateId).toBe('p-dup');
    expect(mergedDup.updated?.createdAt).toBe(500);
    expect(mergedDup.updated?.reviewCount).toBe(7);
    expect(mergedDup.updated?.masteryLevel).toBe(3);

    const audited = markPhrasesAudited([target], ['p-1'], 'gemini:strong', 9900);
    expect(audited.changed).toHaveLength(1);
    expect(audited.phrases[0].polishedAt).toBe(9900);
    expect(audited.phrases[0].polishedByModel).toBe('gemini:strong');
    expect(audited.phrases[0].contentUpdatedAt).toBeUndefined();
  });

  it('returns unavailable source in DemoConversationClient', async () => {
    const demo = new DemoConversationClient();
    const pRes = await demo.auditPhrases({ phrases: [makePhrase({ id: 'p-1' })] });
    const sRes = await demo.auditCustomScenario({ scenario: makeCustomScenario() });
    expect(pRes.source).toBe('unavailable');
    expect(sRes.source).toBe('unavailable');
    expect(pRes.noticeJa).toBeTruthy();
    expect(sRes.noticeJa).toBeTruthy();
  });
});
