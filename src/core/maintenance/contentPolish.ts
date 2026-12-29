import type { PhraseItem, Scenario, SuggestedResponse, WarmupPhrase } from '../types';
import { isReactionPhrase } from '../phrasebook/phrasebook';

export type PolishPriority = 'high' | 'medium';

export type PolishCategory =
  | 'grammar_unnatural'
  | 'meaning_mismatch'
  | 'more_natural'
  | 'clarity_hint';

export const POLISH_CATEGORY_LABELS: Record<PolishCategory, string> = {
  grammar_unnatural: '文法・不自然な直訳',
  meaning_mismatch: '日英の意味ズレ',
  more_natural: 'より自然な定番表現',
  clarity_hint: '分かりやすさ改善',
};

export const POLISH_PRIORITY_LABELS: Record<PolishPriority, string> = {
  high: 'おすすめ度：高',
  medium: 'おすすめ度：中',
};

export const MAX_PHRASES_PER_AUDIT = 15;

export type PhrasePolishField = 'english' | 'japanese' | 'simpleAlternative' | 'nuanceNote' | 'promptEn';

export type PhrasePolishProposal = {
  phraseId: string;
  priority: PolishPriority;
  category: PolishCategory;
  reasonJa: string;
  before: {
    english: string;
    japanese: string;
    simpleAlternative?: string;
    nuanceNote: string;
    promptEn?: string;
  };
  after: {
    english: string;
    japanese: string;
    simpleAlternative?: string;
    nuanceNote: string;
    promptEn?: string;
  };
  changedFields: PhrasePolishField[];
};

export type PhraseAuditResult = {
  source: 'ai' | 'unavailable';
  modelLabel: string;
  checkedIds: string[];
  proposals: PhrasePolishProposal[];
  noticeJa?: string;
};

export type AuditPhrasesParams = {
  phrases: PhraseItem[];
  modelLabel?: string;
};

export type ScenarioFieldKey =
  | 'opening'
  | `hint_${number}`
  | `warmup_${number}`
  | `mission_${number}`;

export type ScenarioPolishSnapshot = {
  english?: string;
  japanese?: string;
  tipJa?: string;
  text?: string;
};

export type ScenarioPolishProposal = {
  id: string;
  fieldKey: ScenarioFieldKey;
  fieldLabelJa: string;
  priority: PolishPriority;
  category: PolishCategory;
  reasonJa: string;
  before: ScenarioPolishSnapshot;
  after: ScenarioPolishSnapshot;
};

export type ScenarioAuditResult = {
  source: 'ai' | 'unavailable';
  modelLabel: string;
  scenarioId: string;
  proposals: ScenarioPolishProposal[];
  noticeJa?: string;
};

export type AuditScenarioParams = {
  scenario: Scenario;
  modelLabel?: string;
};

export function selectPhrasesForAudit(
  phrases: PhraseItem[],
  currentModelId: string,
  options?: { includeAlreadyAudited?: boolean; limit?: number }
): { batch: PhraseItem[]; pendingCount: number; auditedByCurrentCount: number } {
  const limit = Math.max(1, options?.limit ?? MAX_PHRASES_PER_AUDIT);
  const includeAlreadyAudited = options?.includeAlreadyAudited ?? false;

  const unreviewed: PhraseItem[] = [];
  const otherModel: PhraseItem[] = [];
  const sameModel: PhraseItem[] = [];

  for (const item of phrases) {
    if (!item.polishedAt) {
      unreviewed.push(item);
    } else if (item.polishedByModel !== currentModelId) {
      otherModel.push(item);
    } else {
      sameModel.push(item);
    }
  }

  unreviewed.sort((a, b) => b.createdAt - a.createdAt);
  otherModel.sort((a, b) => (a.polishedAt ?? 0) - (b.polishedAt ?? 0));
  sameModel.sort((a, b) => (a.polishedAt ?? 0) - (b.polishedAt ?? 0));

  const pending = [...unreviewed, ...otherModel];
  const pool = includeAlreadyAudited ? [...pending, ...sameModel] : pending;

  return {
    batch: pool.slice(0, limit),
    pendingCount: pending.length,
    auditedByCurrentCount: sameModel.length,
  };
}

export const PHRASE_AUDIT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    proposals: {
      type: 'ARRAY',
      description: 'Only meaningful corrections or clear upgrades. Empty array if all items are already natural.',
      items: {
        type: 'OBJECT',
        properties: {
          phraseId: { type: 'STRING' },
          priority: { type: 'STRING', enum: ['high', 'medium'] },
          category: {
            type: 'STRING',
            enum: ['grammar_unnatural', 'meaning_mismatch', 'more_natural', 'clarity_hint'],
          },
          reasonJa: { type: 'STRING', description: 'One concise Japanese sentence explaining why updating helps.' },
          english: { type: 'STRING', description: 'Revised English text, or empty string to keep unchanged.' },
          japanese: { type: 'STRING', description: 'Revised Japanese text, or empty string to keep unchanged.' },
          simpleAlternative: { type: 'STRING', description: 'Revised simple alternative, or empty string to keep unchanged.' },
          nuanceNote: { type: 'STRING', description: 'Revised Japanese nuance note, or empty string to keep unchanged.' },
          promptEn: { type: 'STRING', description: 'For reaction items only: revised partner English line, or empty string to keep unchanged.' },
        },
        required: [
          'phraseId',
          'priority',
          'category',
          'reasonJa',
          'english',
          'japanese',
          'simpleAlternative',
          'nuanceNote',
          'promptEn',
        ],
      },
    },
  },
  required: ['proposals'],
} as const;

export const SCENARIO_AUDIT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    proposals: {
      type: 'ARRAY',
      description: 'Only meaningful corrections or clear upgrades. Empty array if the scenario is already natural.',
      items: {
        type: 'OBJECT',
        properties: {
          fieldKey: {
            type: 'STRING',
            description: 'One of opening, hint_0..2, warmup_0..3, mission_0..2 matching the provided scenario.',
          },
          priority: { type: 'STRING', enum: ['high', 'medium'] },
          category: {
            type: 'STRING',
            enum: ['grammar_unnatural', 'meaning_mismatch', 'more_natural', 'clarity_hint'],
          },
          reasonJa: { type: 'STRING', description: 'One concise Japanese sentence explaining why updating helps.' },
          english: { type: 'STRING', description: 'Revised English text, or empty string to keep unchanged.' },
          japanese: { type: 'STRING', description: 'Revised Japanese text, or empty string to keep unchanged.' },
          tipJa: { type: 'STRING', description: 'For warmup items only: revised Japanese tip, or empty string to keep unchanged.' },
          text: { type: 'STRING', description: 'For mission items only: revised Japanese mission text, or empty string to keep unchanged.' },
        },
        required: ['fieldKey', 'priority', 'category', 'reasonJa', 'english', 'japanese', 'tipJa', 'text'],
      },
    },
  },
  required: ['proposals'],
} as const;

export function buildPhraseAuditSystemInstruction(): string {
  return [
    'You are a careful senior English editor proofreading saved phrasebook entries for a Japanese learner.',
    'STRICT ANTI-NITPICK RULES:',
    '1. Silence rule: If an entry is already natural, grammatical, and accurately matched in Japanese, DO NOT include it in proposals. Returning {"proposals": []} is completely expected and good.',
    '2. Ignore minor stylistic preferences, synonyms of equal naturalness, or trivial phrasing tweaks.',
    '3. priority = "high": clear grammar error, unnatural literal translation (Japanese-English), inaccurate Japanese meaning, awkward politeness mismatch, or broken note.',
    '4. priority = "medium": understandable as-is, but a noticeably more idiomatic, concise, spoken phrasing or clearer tip would meaningfully help the learner.',
    '5. For entries marked [kind: reaction], japanese is what the PARTNER says (and promptEn is the partner English line), while english is the learner reply. NEVER turn a reaction reply into a literal translation of the partner prompt.',
    '6. Output empty string "" for any field that should stay unchanged. Never invent filler edits.',
    '7. Write reasonJa in 1 concise, encouraging Japanese sentence.',
    '8. Keep internal reasoning brief and output the JSON promptly.',
    '9. Output clean JSON only.',
  ].join('\n');
}

export function buildPhraseAuditJsonInstruction(): string {
  return [
    'Respond ONLY with a single valid JSON object matching this shape (no markdown fences):',
    '{',
    '  "proposals": [',
    '    {',
    '      "phraseId": "exact id from input",',
    '      "priority": "high" | "medium",',
    '      "category": "grammar_unnatural" | "meaning_mismatch" | "more_natural" | "clarity_hint",',
    '      "reasonJa": "変更をおすすめする簡潔な1文の理由",',
    '      "english": "revised English or empty string",',
    '      "japanese": "revised Japanese or empty string",',
    '      "simpleAlternative": "revised simple alternative or empty string",',
    '      "nuanceNote": "revised Japanese nuance note or empty string",',
    '      "promptEn": "reaction partner English or empty string"',
    '    }',
    '  ]',
    '}',
  ].join('\n');
}

export function buildPhraseAuditUserPrompt(phrases: PhraseItem[]): string {
  const lines = ['Review these saved phrasebook entries and return ONLY high-value proposals:'];
  for (const item of phrases) {
    const isReaction = isReactionPhrase(item);
    lines.push('---');
    lines.push(`phraseId: ${item.id}`);
    lines.push(`kind: ${isReaction ? 'reaction' : 'translate'}`);
    lines.push(`scenario: ${item.scenarioTitleJa}`);
    if (isReaction && item.promptEn) {
      lines.push(`promptEn: ${item.promptEn}`);
    }
    lines.push(`english: ${item.english}`);
    lines.push(`japanese: ${item.japanese}`);
    if (item.simpleAlternative) {
      lines.push(`simpleAlternative: ${item.simpleAlternative}`);
    }
    if (item.nuanceNote) {
      lines.push(`nuanceNote: ${item.nuanceNote}`);
    }
  }
  return lines.join('\n');
}

export function buildScenarioAuditSystemInstruction(): string {
  return [
    'You are a careful senior English editor proofreading a custom English roleplay scenario created for a Japanese learner.',
    'STRICT ANTI-NITPICK RULES:',
    '1. Silence rule: If a field is already natural, realistic, and accurate, DO NOT include it in proposals. Returning {"proposals": []} is completely expected and good.',
    '2. Ignore trivial wording preferences or optional synonyms.',
    '3. priority = "high": grammar errors, unnatural textbook/literal phrasing, mismatched Japanese translation, or confusing/off-topic hint or mission.',
    '4. priority = "medium": usable as-is, but a noticeably smoother spoken phrase, better reply hint, or clearer tip would improve practice quality.',
    '5. Valid fieldKey values are ONLY those listed in the input (opening, hint_0..2, warmup_0..3, mission_0..2).',
    '6. Output empty string "" for any sub-field that should remain unchanged.',
    '7. Write reasonJa in 1 concise Japanese sentence.',
    '8. Keep internal reasoning brief and output the JSON promptly.',
    '9. Output clean JSON only.',
  ].join('\n');
}

export function buildScenarioAuditJsonInstruction(): string {
  return [
    'Respond ONLY with a single valid JSON object matching this shape (no markdown fences):',
    '{',
    '  "proposals": [',
    '    {',
    '      "fieldKey": "opening" | "hint_0" | "warmup_0" | "mission_0",',
    '      "priority": "high" | "medium",',
    '      "category": "grammar_unnatural" | "meaning_mismatch" | "more_natural" | "clarity_hint",',
    '      "reasonJa": "変更をおすすめする簡潔な1文の理由",',
    '      "english": "revised English or empty string",',
    '      "japanese": "revised Japanese or empty string",',
    '      "tipJa": "revised warmup tip or empty string",',
    '      "text": "revised mission text or empty string"',
    '    }',
    '  ]',
    '}',
  ].join('\n');
}

export function buildScenarioAuditUserPrompt(scenario: Scenario): string {
  const lines = [
    `Scenario title: ${scenario.titleJa} (${scenario.titleEn})`,
    `Level: ${scenario.level} / Category: ${scenario.category}`,
    `Description: ${scenario.descriptionJa}`,
    `AI role: ${scenario.aiRole}`,
    '---',
    `[opening] english: ${scenario.openingMessageEn}`,
    `[opening] japanese: ${scenario.openingMessageJa}`,
  ];
  scenario.initialHints.forEach((hint, idx) => {
    lines.push(`[hint_${idx}] english: ${hint.english}`);
    lines.push(`[hint_${idx}] japanese: ${hint.japanese}`);
  });
  scenario.warmupPhrases.forEach((wp, idx) => {
    lines.push(`[warmup_${idx}] english: ${wp.english}`);
    lines.push(`[warmup_${idx}] japanese: ${wp.japanese}`);
    lines.push(`[warmup_${idx}] tipJa: ${wp.tipJa}`);
  });
  (scenario.missions ?? []).forEach((mission, idx) => {
    lines.push(`[mission_${idx}] text: ${mission}`);
  });
  return lines.join('\n');
}

const VALID_PRIORITIES = new Set<PolishPriority>(['high', 'medium']);
const VALID_CATEGORIES = new Set<PolishCategory>([
  'grammar_unnatural',
  'meaning_mismatch',
  'more_natural',
  'clarity_hint',
]);

function asPriority(value: unknown): PolishPriority {
  return typeof value === 'string' && VALID_PRIORITIES.has(value as PolishPriority)
    ? (value as PolishPriority)
    : 'medium';
}

function asCategory(value: unknown): PolishCategory {
  return typeof value === 'string' && VALID_CATEGORIES.has(value as PolishCategory)
    ? (value as PolishCategory)
    : 'more_natural';
}

function normalizeWs(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function sortByPriority<T extends { priority: PolishPriority }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.priority === b.priority) return 0;
    return a.priority === 'high' ? -1 : 1;
  });
}

export function buildUnavailablePhraseAudit(params: AuditPhrasesParams): PhraseAuditResult {
  return {
    source: 'unavailable',
    modelLabel: params.modelLabel ?? 'demo',
    checkedIds: [],
    proposals: [],
    noticeJa:
      '表現の AI 校正を利用するには、設定画面で Gemini・OpenAI・Claude・互換 AI（または対応端末の内蔵 AI）を接続してください。',
  };
}

export function buildUnavailableScenarioAudit(params: AuditScenarioParams): ScenarioAuditResult {
  return {
    source: 'unavailable',
    modelLabel: params.modelLabel ?? 'demo',
    scenarioId: params.scenario.id,
    proposals: [],
    noticeJa:
      '自作シーンの AI 校正を利用するには、設定画面で Gemini・OpenAI・Claude・互換 AI（または対応端末の内蔵 AI）を接続してください。',
  };
}

export function normalizePhraseAuditResult(
  raw: unknown,
  params: AuditPhrasesParams
): PhraseAuditResult {
  const modelLabel = params.modelLabel ?? 'ai';
  const checkedIds = params.phrases.map((p) => p.id);
  const byId = new Map(params.phrases.map((p) => [p.id, p]));

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { source: 'ai', modelLabel, checkedIds, proposals: [] };
  }

  const rawList = Array.isArray((raw as Record<string, unknown>).proposals)
    ? ((raw as Record<string, unknown>).proposals as unknown[])
    : [];

  const seen = new Set<string>();
  const proposals: PhrasePolishProposal[] = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const phraseId = typeof rec.phraseId === 'string' ? rec.phraseId.trim() : '';
    if (!phraseId || seen.has(phraseId)) continue;
    const target = byId.get(phraseId);
    if (!target) continue;

    const rawEn = typeof rec.english === 'string' ? rec.english.trim() : '';
    const rawJa = typeof rec.japanese === 'string' ? rec.japanese.trim() : '';
    const rawAlt = typeof rec.simpleAlternative === 'string' ? rec.simpleAlternative.trim() : '';
    const rawNote = typeof rec.nuanceNote === 'string' ? rec.nuanceNote.trim() : '';
    const rawPromptEn = typeof rec.promptEn === 'string' ? rec.promptEn.trim() : '';

    const nextEn = rawEn || target.english;
    const nextJa = rawJa || target.japanese;
    const nextAlt = rawAlt || target.simpleAlternative;
    const nextNote = rawNote || target.nuanceNote;
    const isReaction = isReactionPhrase(target);
    const nextPromptEn = isReaction ? rawPromptEn || target.promptEn : target.promptEn;

    const changedFields: PhrasePolishField[] = [];
    if (normalizeWs(nextEn) !== normalizeWs(target.english)) {
      changedFields.push('english');
    }
    if (nextJa !== target.japanese.trim()) {
      changedFields.push('japanese');
    }
    if ((nextAlt ?? '') !== (target.simpleAlternative?.trim() ?? '')) {
      changedFields.push('simpleAlternative');
    }
    if (nextNote !== target.nuanceNote.trim()) {
      changedFields.push('nuanceNote');
    }
    if (isReaction && (nextPromptEn ?? '') !== (target.promptEn?.trim() ?? '')) {
      changedFields.push('promptEn');
    }

    if (changedFields.length === 0) continue;

    const reasonJa =
      typeof rec.reasonJa === 'string' && rec.reasonJa.trim()
        ? rec.reasonJa.trim()
        : 'より自然で伝わりやすい表現への更新候補です。';

    seen.add(phraseId);
    proposals.push({
      phraseId,
      priority: asPriority(rec.priority),
      category: asCategory(rec.category),
      reasonJa,
      before: {
        english: target.english,
        japanese: target.japanese,
        ...(target.simpleAlternative ? { simpleAlternative: target.simpleAlternative } : {}),
        nuanceNote: target.nuanceNote,
        ...(isReaction && target.promptEn ? { promptEn: target.promptEn } : {}),
      },
      after: {
        english: nextEn,
        japanese: nextJa,
        ...(nextAlt ? { simpleAlternative: nextAlt } : {}),
        nuanceNote: nextNote,
        ...(isReaction && nextPromptEn ? { promptEn: nextPromptEn } : {}),
      },
      changedFields,
    });
  }

  return {
    source: 'ai',
    modelLabel,
    checkedIds,
    proposals: sortByPriority(proposals),
  };
}

function resolveScenarioField(
  scenario: Scenario,
  fieldKey: string
): { key: ScenarioFieldKey; labelJa: string; before: ScenarioPolishSnapshot } | null {
  if (fieldKey === 'opening') {
    return {
      key: 'opening',
      labelJa: '最初の一言',
      before: {
        english: scenario.openingMessageEn,
        japanese: scenario.openingMessageJa,
      },
    };
  }

  const hintMatch = fieldKey.match(/^hint_(\d+)$/);
  if (hintMatch) {
    const idx = Number(hintMatch[1]);
    const hint = scenario.initialHints[idx];
    if (!hint) return null;
    return {
      key: `hint_${idx}`,
      labelJa: `返答ヒント ${idx + 1}`,
      before: {
        english: hint.english,
        japanese: hint.japanese,
      },
    };
  }

  const warmupMatch = fieldKey.match(/^warmup_(\d+)$/);
  if (warmupMatch) {
    const idx = Number(warmupMatch[1]);
    const wp = scenario.warmupPhrases[idx];
    if (!wp) return null;
    return {
      key: `warmup_${idx}`,
      labelJa: `事前フレーズ ${idx + 1}`,
      before: {
        english: wp.english,
        japanese: wp.japanese,
        tipJa: wp.tipJa,
      },
    };
  }

  const missionMatch = fieldKey.match(/^mission_(\d+)$/);
  if (missionMatch) {
    const idx = Number(missionMatch[1]);
    const text = scenario.missions?.[idx];
    if (typeof text !== 'string') return null;
    return {
      key: `mission_${idx}`,
      labelJa: `ミッション ${idx + 1}`,
      before: { text },
    };
  }

  return null;
}

export function normalizeScenarioAuditResult(
  raw: unknown,
  params: AuditScenarioParams
): ScenarioAuditResult {
  const { scenario } = params;
  const modelLabel = params.modelLabel ?? 'ai';

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { source: 'ai', modelLabel, scenarioId: scenario.id, proposals: [] };
  }

  const rawList = Array.isArray((raw as Record<string, unknown>).proposals)
    ? ((raw as Record<string, unknown>).proposals as unknown[])
    : [];

  const seen = new Set<string>();
  const proposals: ScenarioPolishProposal[] = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const rawKey = typeof rec.fieldKey === 'string' ? rec.fieldKey.trim() : '';
    if (!rawKey || seen.has(rawKey)) continue;
    const resolved = resolveScenarioField(scenario, rawKey);
    if (!resolved) continue;

    let after: ScenarioPolishSnapshot;
    let changed = false;

    if (resolved.key.startsWith('mission_')) {
      const rawText = typeof rec.text === 'string' ? rec.text.trim() : '';
      const nextText = rawText || resolved.before.text || '';
      after = { text: nextText };
      changed = nextText !== (resolved.before.text ?? '').trim();
    } else if (resolved.key.startsWith('warmup_')) {
      const rawEn = typeof rec.english === 'string' ? rec.english.trim() : '';
      const rawJa = typeof rec.japanese === 'string' ? rec.japanese.trim() : '';
      const rawTip = typeof rec.tipJa === 'string' ? rec.tipJa.trim() : '';
      const nextEn = rawEn || resolved.before.english || '';
      const nextJa = rawJa || resolved.before.japanese || '';
      const nextTip = rawTip || resolved.before.tipJa || '';
      after = { english: nextEn, japanese: nextJa, tipJa: nextTip };
      changed =
        normalizeWs(nextEn) !== normalizeWs(resolved.before.english ?? '') ||
        nextJa !== (resolved.before.japanese ?? '').trim() ||
        nextTip !== (resolved.before.tipJa ?? '').trim();
    } else {
      const rawEn = typeof rec.english === 'string' ? rec.english.trim() : '';
      const rawJa = typeof rec.japanese === 'string' ? rec.japanese.trim() : '';
      const nextEn = rawEn || resolved.before.english || '';
      const nextJa = rawJa || resolved.before.japanese || '';
      after = { english: nextEn, japanese: nextJa };
      changed =
        normalizeWs(nextEn) !== normalizeWs(resolved.before.english ?? '') ||
        nextJa !== (resolved.before.japanese ?? '').trim();
    }

    if (!changed) continue;

    const reasonJa =
      typeof rec.reasonJa === 'string' && rec.reasonJa.trim()
        ? rec.reasonJa.trim()
        : 'より自然で実践的な表現への更新候補です。';

    seen.add(resolved.key);
    proposals.push({
      id: `${scenario.id}:${resolved.key}`,
      fieldKey: resolved.key,
      fieldLabelJa: resolved.labelJa,
      priority: asPriority(rec.priority),
      category: asCategory(rec.category),
      reasonJa,
      before: resolved.before,
      after,
    });
  }

  return {
    source: 'ai',
    modelLabel,
    scenarioId: scenario.id,
    proposals: sortByPriority(proposals),
  };
}

export function applyScenarioPolishProposals(
  scenario: Scenario,
  proposals: ScenarioPolishProposal[],
  selectedIds: Set<string> | string[],
  modelLabel: string,
  now = Date.now()
): { scenario: Scenario; appliedCount: number } {
  const selectedSet = selectedIds instanceof Set ? selectedIds : new Set(selectedIds);
  let openingMessageEn = scenario.openingMessageEn;
  let openingMessageJa = scenario.openingMessageJa;
  const initialHints: SuggestedResponse[] = scenario.initialHints.map((h) => ({ ...h }));
  const warmupPhrases: WarmupPhrase[] = scenario.warmupPhrases.map((w) => ({ ...w }));
  const missions = scenario.missions ? [...scenario.missions] : undefined;

  let appliedCount = 0;

  for (const proposal of proposals) {
    if (!selectedSet.has(proposal.id)) continue;

    if (proposal.fieldKey === 'opening') {
      if (proposal.after.english) openingMessageEn = proposal.after.english.trim();
      if (proposal.after.japanese !== undefined) openingMessageJa = proposal.after.japanese.trim();
      appliedCount += 1;
      continue;
    }

    const hintMatch = proposal.fieldKey.match(/^hint_(\d+)$/);
    if (hintMatch) {
      const idx = Number(hintMatch[1]);
      if (initialHints[idx]) {
        initialHints[idx] = {
          english: proposal.after.english?.trim() || initialHints[idx].english,
          japanese: proposal.after.japanese?.trim() || initialHints[idx].japanese,
        };
        appliedCount += 1;
      }
      continue;
    }

    const warmupMatch = proposal.fieldKey.match(/^warmup_(\d+)$/);
    if (warmupMatch) {
      const idx = Number(warmupMatch[1]);
      if (warmupPhrases[idx]) {
        warmupPhrases[idx] = {
          ...warmupPhrases[idx],
          english: proposal.after.english?.trim() || warmupPhrases[idx].english,
          japanese: proposal.after.japanese?.trim() || warmupPhrases[idx].japanese,
          tipJa:
            proposal.after.tipJa !== undefined
              ? proposal.after.tipJa.trim()
              : warmupPhrases[idx].tipJa,
        };
        appliedCount += 1;
      }
      continue;
    }

    const missionMatch = proposal.fieldKey.match(/^mission_(\d+)$/);
    if (missionMatch && missions) {
      const idx = Number(missionMatch[1]);
      if (typeof missions[idx] === 'string' && proposal.after.text?.trim()) {
        missions[idx] = proposal.after.text.trim();
        appliedCount += 1;
      }
    }
  }

  const nextScenario: Scenario = {
    ...scenario,
    openingMessageEn,
    openingMessageJa,
    initialHints,
    warmupPhrases,
    ...(missions ? { missions } : {}),
    polishedAt: now,
    polishedByModel: modelLabel,
    ...(appliedCount > 0 ? { contentUpdatedAt: now } : {}),
  };

  return { scenario: nextScenario, appliedCount };
}
