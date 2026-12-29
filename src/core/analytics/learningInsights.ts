import type { PronunciationHotspot } from './analytics';
import { isSpecialDrillScenarioId } from '../spontaneity/metrics';
import type {
  DifficultyLevel,
  PhraseItem,
  ScenarioCategory,
  SessionRecord,
} from '../types';

export type ExpressionUpgradeSuggestion = {
  id: string;
  originalExcerpt: string;
  upgradedEnglish: string;
  japanese: string;
  simpleAlternative?: string;
  reasonJa: string;
  sourceScenarioTitleJa: string;
};

export type DerivedRoleplayIdea = {
  id: string;
  titleJa: string;
  promptJa: string;
  reasonJa: string;
  category: ScenarioCategory;
  level: DifficultyLevel;
};

export type LearningInsightsResult = {
  source: 'ai' | 'local';
  analyzedSessionCount: number;
  summaryJa: string;
  expressionTips: ExpressionUpgradeSuggestion[];
  roleplayIdeas: DerivedRoleplayIdea[];
  generatedAt: string;
};

export type GenerateLearningInsightsParams = {
  sessions: SessionRecord[];
  existingPhrases: PhraseItem[];
  pronunciationHotspots?: PronunciationHotspot[];
};

const VALID_CATEGORIES = new Set<ScenarioCategory>(['daily', 'travel', 'business', 'freetalk']);
const VALID_LEVELS = new Set<DifficultyLevel>(['beginner', 'intermediate', 'advanced']);

function normalizeKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function asTrimmed(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

export function selectSessionsForInsights(
  sessions: SessionRecord[],
  limit = 5
): SessionRecord[] {
  if (limit <= 0) return [];
  const regular = sessions.filter(
    (s) => !isSpecialDrillScenarioId(s.scenarioId) && s.messages.length > 0
  );
  const freetalk = regular
    .filter((s) => s.category === 'freetalk')
    .sort((a, b) => b.endedAt - a.endedAt);
  const others = regular
    .filter((s) => s.category !== 'freetalk')
    .sort((a, b) => b.endedAt - a.endedAt);

  return [...freetalk, ...others].slice(0, limit);
}

export function buildLocalLearningInsights(
  params: GenerateLearningInsightsParams,
  now = Date.now()
): LearningInsightsResult {
  const selected = selectSessionsForInsights(params.sessions, 5);
  if (selected.length === 0) {
    return {
      source: 'local',
      analyzedSessionCount: 0,
      summaryJa: 'まだ分析できる会話履歴がありません。ロールプレイやフリートークを1回終えると、表現の磨き上げと次の練習候補を提案できます。',
      expressionTips: [],
      roleplayIdeas: [],
      generatedAt: new Date(now).toISOString(),
    };
  }

  const savedKeys = new Set(params.existingPhrases.map((p) => normalizeKey(p.english)));
  const seenTipKeys = new Set<string>();
  const expressionTips: ExpressionUpgradeSuggestion[] = [];

  for (const session of selected) {
    for (const msg of session.messages) {
      if (expressionTips.length >= 3) break;

      if (msg.grammarFeedback && !msg.grammarFeedback.isGreat) {
        const candidate = (
          msg.grammarFeedback.naturalAlternative || msg.grammarFeedback.corrected
        ).trim();
        const key = normalizeKey(candidate);
        if (candidate && !savedKeys.has(key) && !seenTipKeys.has(key)) {
          seenTipKeys.add(key);
          expressionTips.push({
            id: `insight-exp-${expressionTips.length + 1}`,
            originalExcerpt: msg.grammarFeedback.original.trim(),
            upgradedEnglish: candidate,
            japanese: msg.japaneseTranslation?.trim() || '会話で出た表現の自然な言い換え',
            simpleAlternative:
              msg.grammarFeedback.corrected.trim() &&
              normalizeKey(msg.grammarFeedback.corrected) !== key
                ? msg.grammarFeedback.corrected.trim()
                : undefined,
            reasonJa:
              msg.grammarFeedback.explanationJa.trim() ||
              'より自然な言い回しとして覚えておくと便利です。',
            sourceScenarioTitleJa: session.scenarioTitleJa,
          });
          continue;
        }
      }

      if (msg.coachAdvice?.naturalOption?.english) {
        const candidate = msg.coachAdvice.naturalOption.english.trim();
        const key = normalizeKey(candidate);
        if (candidate && !savedKeys.has(key) && !seenTipKeys.has(key)) {
          seenTipKeys.add(key);
          expressionTips.push({
            id: `insight-exp-${expressionTips.length + 1}`,
            originalExcerpt: msg.text.trim(),
            upgradedEnglish: candidate,
            japanese: msg.coachAdvice.naturalOption.japaneseNote.trim() || 'コーチが提案した表現',
            simpleAlternative: msg.coachAdvice.simpleOption?.english?.trim() || undefined,
            reasonJa:
              msg.coachAdvice.explanation.trim() ||
              '日本語で迷った場面でそのまま使える自然な一言です。',
            sourceScenarioTitleJa: session.scenarioTitleJa,
          });
        }
      }
    }
    if (expressionTips.length >= 3) break;
  }

  const roleplayIdeas: DerivedRoleplayIdea[] = [];
  const freetalkSession = selected.find((s) => s.category === 'freetalk');
  if (freetalkSession) {
    roleplayIdeas.push({
      id: 'insight-roleplay-1',
      titleJa: `「${freetalkSession.scenarioTitleJa}」を深掘り`,
      promptJa: `${freetalkSession.scenarioTitleJa}の続きとして、感想や理由をもう一歩深く話すフリートーク`,
      reasonJa: '直近のフリートークを土台に、表現の引き出しを増やす練習です。',
      category: 'freetalk',
      level: freetalkSession.level,
    });
  }

  const highHelpSession = [...selected].sort((a, b) => b.coachHelpCount - a.coachHelpCount)[0];
  if (highHelpSession && roleplayIdeas.length < 2 && highHelpSession.id !== freetalkSession?.id) {
    roleplayIdeas.push({
      id: `insight-roleplay-${roleplayIdeas.length + 1}`,
      titleJa: `${highHelpSession.scenarioTitleJa}・応用編`,
      promptJa: `${highHelpSession.scenarioTitleJa}で少し違う条件や追加のお願いを切り出す応用ロールプレイ`,
      reasonJa:
        highHelpSession.coachHelpCount > 0
          ? `コーチ補助を ${highHelpSession.coachHelpCount} 回使った場面を応用で仕上げましょう。`
          : '直近の会話を少し応用して定着させる練習です。',
      category: highHelpSession.category,
      level: highHelpSession.level,
    });
  }

  const topHotspot = params.pronunciationHotspots?.[0];
  if (roleplayIdeas.length < 2 && topHotspot) {
    const sample = topHotspot.sampleWords.slice(0, 2).join('・');
    roleplayIdeas.push({
      id: `insight-roleplay-${roleplayIdeas.length + 1}`,
      titleJa: `${topHotspot.label}を意識する日常会話`,
      promptJa: `${sample || topHotspot.label} を含むフレーズが自然に出てくる気楽なカフェや職場の雑談`,
      reasonJa: `苦手な発音「${topHotspot.label}」を実際の会話の中で試せます。`,
      category: 'daily',
      level: selected[0].level,
    });
  }

  if (roleplayIdeas.length === 0) {
    const base = selected[0];
    roleplayIdeas.push({
      id: 'insight-roleplay-1',
      titleJa: `${base.scenarioTitleJa}の続きトーク`,
      promptJa: `${base.scenarioTitleJa}のあとで、次にやりたい予定や希望を伝える会話`,
      reasonJa: '直近の会話から自然につながる次のテーマです。',
      category: base.category,
      level: base.level,
    });
  }

  const freetalkCount = selected.filter((s) => s.category === 'freetalk').length;
  const summaryJa =
    expressionTips.length > 0
      ? `直近 ${selected.length} 件の会話${freetalkCount > 0 ? `（フリートーク ${freetalkCount} 件含む）` : ''}から、未保存の表現アップグレード ${expressionTips.length} 件と次の練習候補を抽出しました。`
      : `直近 ${selected.length} 件の会話を確認しました。新しい未保存の添削は見つかりませんでしたが、続きの練習候補をまとめました。`;

  return {
    source: 'local',
    analyzedSessionCount: selected.length,
    summaryJa,
    expressionTips,
    roleplayIdeas: roleplayIdeas.slice(0, 2),
    generatedAt: new Date(now).toISOString(),
  };
}

export const LEARNING_INSIGHTS_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summaryJa: {
      type: 'STRING',
      description: 'Encouraging 1-2 sentence Japanese summary of learner patterns from the recent conversations.',
    },
    expressionTips: {
      type: 'ARRAY',
      description: 'Up to 3 practical English expression upgrades not yet in existingPhrases.',
      items: {
        type: 'OBJECT',
        properties: {
          originalExcerpt: { type: 'STRING' },
          upgradedEnglish: { type: 'STRING' },
          japanese: { type: 'STRING' },
          simpleAlternative: { type: 'STRING' },
          reasonJa: { type: 'STRING' },
          sourceScenarioTitleJa: { type: 'STRING' },
        },
        required: [
          'originalExcerpt',
          'upgradedEnglish',
          'japanese',
          'reasonJa',
          'sourceScenarioTitleJa',
        ],
      },
    },
    roleplayIdeas: {
      type: 'ARRAY',
      description: 'Up to 2 derived roleplay practice ideas based on past conversation topics.',
      items: {
        type: 'OBJECT',
        properties: {
          titleJa: { type: 'STRING' },
          promptJa: { type: 'STRING' },
          reasonJa: { type: 'STRING' },
          category: { type: 'STRING', enum: ['daily', 'travel', 'business', 'freetalk'] },
          level: { type: 'STRING', enum: ['beginner', 'intermediate', 'advanced'] },
        },
        required: ['titleJa', 'promptJa', 'reasonJa', 'category', 'level'],
      },
    },
  },
  required: ['summaryJa', 'expressionTips', 'roleplayIdeas'],
} as const;

export function buildLearningInsightsSystemInstruction(
  params: GenerateLearningInsightsParams
): string {
  const savedSample = params.existingPhrases
    .slice(0, 15)
    .map((p) => p.english)
    .join(' | ');
  const hotspots = (params.pronunciationHotspots ?? [])
    .slice(0, 3)
    .map((h) => `${h.label} (${h.count}x)`)
    .join(', ');

  return [
    'You are a warm, practical English learning coach analyzing a Japanese learner’s recent conversations.',
    'Goals:',
    '1. Write a concise, encouraging summaryJa (1-2 short Japanese sentences) highlighting good habits and one gentle next focus.',
    '2. Suggest up to 3 practical expressionTips (natural English upgrades grounded in what the learner actually said or needed Japanese help for). Do NOT repeat already-saved phrases.',
    '3. Suggest up to 2 derived roleplayIdeas inspired by topics the learner actually discussed (especially free-talk), with a clear 1-line Japanese promptJa ready for scenario generation.',
    savedSample ? `Already saved phrases (skip duplicates): ${savedSample}` : '',
    hotspots ? `Top pronunciation hotspots: ${hotspots}` : '',
    'Keep everything short, immediately usable, and free of overwhelming grammar jargon. Output clean JSON only.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildLearningInsightsJsonInstruction(): string {
  return [
    'Respond ONLY with a single valid JSON object matching this shape (no markdown fences):',
    '{',
    '  "summaryJa": "1〜2文の励ましとポイント",',
    '  "expressionTips": [{',
    '    "originalExcerpt": "元発言または日本語ヘルプ",',
    '    "upgradedEnglish": "より自然な英語表現",',
    '    "japanese": "日本語訳",',
    '    "simpleAlternative": "さらに簡単な言い方（任意）",',
    '    "reasonJa": "おすすめの理由（1文）",',
    '    "sourceScenarioTitleJa": "元の会話タイトル"',
    '  }],',
    '  "roleplayIdeas": [{',
    '    "titleJa": "短い日本語タイトル",',
    '    "promptJa": "シナリオ生成に渡す1行の日本語テーマ",',
    '    "reasonJa": "おすすめ理由（1文）",',
    '    "category": "daily" | "travel" | "business" | "freetalk",',
    '    "level": "beginner" | "intermediate" | "advanced"',
    '  }]',
    '}',
  ].join('\n');
}

export function buildLearningInsightsUserDigest(
  params: GenerateLearningInsightsParams,
  maxChars = 2500
): string {
  const selected = selectSessionsForInsights(params.sessions, 5);
  const chunks: string[] = [];

  for (const session of selected) {
    const header = `[${session.category}/${session.level}] ${session.scenarioTitleJa} (coachHelp:${session.coachHelpCount})`;
    const lines: string[] = [header];
    for (const msg of session.messages.slice(-8)) {
      if (msg.sender === 'user') {
        const prefix = msg.detectedLanguage === 'ja' ? 'User(JA)' : 'User';
        lines.push(`${prefix}: ${msg.text.trim().slice(0, 140)}`);
        if (msg.grammarFeedback && !msg.grammarFeedback.isGreat) {
          lines.push(`  -> better: ${msg.grammarFeedback.naturalAlternative || msg.grammarFeedback.corrected}`);
        }
      } else if (msg.sender === 'coach' && msg.coachAdvice?.naturalOption?.english) {
        lines.push(`Coach suggested: ${msg.coachAdvice.naturalOption.english}`);
      }
    }
    chunks.push(lines.join('\n'));
  }

  return chunks.join('\n\n').slice(0, maxChars);
}

export function normalizeLearningInsights(
  raw: unknown,
  params: GenerateLearningInsightsParams,
  source: 'ai' | 'local',
  now = Date.now()
): LearningInsightsResult {
  const fallback = buildLocalLearningInsights(params, now);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }

  const obj = raw as Record<string, unknown>;
  const savedKeys = new Set(params.existingPhrases.map((p) => normalizeKey(p.english)));
  const seenKeys = new Set<string>();

  const parsedTips: ExpressionUpgradeSuggestion[] = [];
  if (Array.isArray(obj.expressionTips)) {
    for (const item of obj.expressionTips) {
      if (parsedTips.length >= 3) break;
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const upgradedEnglish = asTrimmed(rec.upgradedEnglish);
      const japanese = asTrimmed(rec.japanese);
      if (!upgradedEnglish || !japanese) continue;
      const key = normalizeKey(upgradedEnglish);
      if (savedKeys.has(key) || seenKeys.has(key)) continue;
      seenKeys.add(key);

      parsedTips.push({
        id: `insight-exp-${parsedTips.length + 1}`,
        originalExcerpt: asTrimmed(rec.originalExcerpt),
        upgradedEnglish,
        japanese,
        simpleAlternative: asTrimmed(rec.simpleAlternative) || undefined,
        reasonJa: asTrimmed(rec.reasonJa, '会話の幅を広げる自然な言い回しです。'),
        sourceScenarioTitleJa: asTrimmed(rec.sourceScenarioTitleJa, '過去の会話'),
      });
    }
  }

  const parsedIdeas: DerivedRoleplayIdea[] = [];
  if (Array.isArray(obj.roleplayIdeas)) {
    for (const item of obj.roleplayIdeas) {
      if (parsedIdeas.length >= 2) break;
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const titleJa = asTrimmed(rec.titleJa);
      const promptJa = asTrimmed(rec.promptJa);
      if (!titleJa || !promptJa) continue;

      const category: ScenarioCategory =
        typeof rec.category === 'string' && VALID_CATEGORIES.has(rec.category as ScenarioCategory)
          ? (rec.category as ScenarioCategory)
          : 'freetalk';
      const level: DifficultyLevel =
        typeof rec.level === 'string' && VALID_LEVELS.has(rec.level as DifficultyLevel)
          ? (rec.level as DifficultyLevel)
          : 'beginner';

      parsedIdeas.push({
        id: `insight-roleplay-${parsedIdeas.length + 1}`,
        titleJa,
        promptJa,
        reasonJa: asTrimmed(rec.reasonJa, '過去の話題から発展させた練習テーマです。'),
        category,
        level,
      });
    }
  }

  return {
    source,
    analyzedSessionCount: fallback.analyzedSessionCount,
    summaryJa: asTrimmed(obj.summaryJa, fallback.summaryJa),
    expressionTips: parsedTips.length > 0 ? parsedTips : fallback.expressionTips,
    roleplayIdeas: parsedIdeas.length > 0 ? parsedIdeas : fallback.roleplayIdeas,
    generatedAt: new Date(now).toISOString(),
  };
}

export function createPhraseFromInsight(
  tip: ExpressionUpgradeSuggestion,
  now = Date.now()
): PhraseItem {
  return {
    id: `phrase-${now}-${Math.random().toString(36).slice(2, 8)}`,
    english: tip.upgradedEnglish.trim(),
    japanese: tip.japanese.trim(),
    simpleAlternative: tip.simpleAlternative?.trim() || undefined,
    nuanceNote: tip.reasonJa.trim(),
    scenarioId: 'learning-insight',
    scenarioTitleJa: tip.sourceScenarioTitleJa.trim() || '履歴からの学習提案',
    source: 'feedback',
    createdAt: now,
    lastReviewedAt: null,
    nextReviewAt: now,
    reviewCount: 0,
    masteryLevel: 0,
  };
}
