import { isValidFsrsCard } from '../phrasebook/fsrs';
import type {
  AppSettings,
  ChatMessage,
  DifficultyLevel,
  PhraseItem,
  Scenario,
  ScenarioCategory,
  SessionRecord,
} from '../types';

export const SECRET_SETTING_KEYS = [
  'geminiApiKey',
  'openaiApiKey',
  'customApiKey',
  'claudeApiKey',
  'googleDriveClientId',
  'lastDriveSyncAt',
] as const;

export type BackupPreferences = Omit<AppSettings, (typeof SECRET_SETTING_KEYS)[number]>;

export type KoeTalkBackupV1 = {
  schema: 'koetalk-backup';
  version: 1;
  exportedAt: string;
  phrases: PhraseItem[];
  sessions: SessionRecord[];
  customScenarios?: Scenario[];
  preferences: BackupPreferences;
};

const VALID_CATEGORIES = new Set<ScenarioCategory>(['daily', 'travel', 'business', 'freetalk']);
const VALID_LEVELS = new Set<DifficultyLevel>(['beginner', 'intermediate', 'advanced']);
const VALID_SOURCES = new Set<PhraseItem['source']>(['coach', 'feedback', 'manual']);
const VALID_PROVIDERS = new Set<AppSettings['aiProvider']>([
  'gemini',
  'openai',
  'openai_compatible',
  'claude',
  'local',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asMasteryLevel(value: unknown): 0 | 1 | 2 | 3 {
  if (value === 1 || value === 2 || value === 3) return value;
  return 0;
}

function pickReminderTime(raw: unknown): string {
  if (typeof raw === 'string' && /^\d{1,2}:\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return '21:00';
}

function pickPreferences(raw: unknown): BackupPreferences {
  const src = isRecord(raw) ? raw : {};
  const speechRate = asFiniteNumber(src.speechRate, 0.95);
  const clampedRate = Math.min(1.5, Math.max(0.6, speechRate));
  const aiProvider =
    typeof src.aiProvider === 'string' &&
    VALID_PROVIDERS.has(src.aiProvider as AppSettings['aiProvider'])
      ? (src.aiProvider as AppSettings['aiProvider'])
      : 'gemini';

  return {
    aiProvider,
    geminiModel:
      typeof src.geminiModel === 'string' && src.geminiModel.trim()
        ? src.geminiModel.trim()
        : 'gemini-3.5-flash-lite',
    openaiModel:
      typeof src.openaiModel === 'string' && src.openaiModel.trim()
        ? src.openaiModel.trim()
        : 'gpt-4o-mini',
    customBaseUrl: typeof src.customBaseUrl === 'string' ? src.customBaseUrl.trim() : '',
    customModel: typeof src.customModel === 'string' ? src.customModel.trim() : '',
    customAudioMode: src.customAudioMode === 'native_audio' ? 'native_audio' : 'transcribe_then_chat',
    customSttBaseUrl: typeof src.customSttBaseUrl === 'string' ? src.customSttBaseUrl.trim() : '',
    customSttModel:
      typeof src.customSttModel === 'string' && src.customSttModel.trim()
        ? src.customSttModel.trim()
        : 'whisper-1',
    claudeModel:
      typeof src.claudeModel === 'string' && src.claudeModel.trim()
        ? src.claudeModel.trim()
        : 'claude-sonnet-4-20250514',
    driveSyncScope: src.driveSyncScope === 'file' ? 'file' : 'appdata',
    speechRate: clampedRate,
    ttsEngine: src.ttsEngine === 'ai' ? 'ai' : 'browser',
    aiTtsVoice:
      typeof src.aiTtsVoice === 'string' && src.aiTtsVoice.trim()
        ? src.aiTtsVoice.trim()
        : 'auto',
    customTtsBaseUrl: typeof src.customTtsBaseUrl === 'string' ? src.customTtsBaseUrl.trim() : '',
    customTtsModel:
      typeof src.customTtsModel === 'string' && src.customTtsModel.trim()
        ? src.customTtsModel.trim()
        : 'tts-1',
    showSubtitles: typeof src.showSubtitles === 'boolean' ? src.showSubtitles : true,
    showJapaneseTranslation:
      typeof src.showJapaneseTranslation === 'boolean' ? src.showJapaneseTranslation : true,
    autoPlayAiVoice: typeof src.autoPlayAiVoice === 'boolean' ? src.autoPlayAiVoice : true,
    pttInputMode: src.pttInputMode === 'toggle' ? 'toggle' : 'hold',
    reminderTime: pickReminderTime(src.reminderTime),
    dailyGoalMinutes: Math.min(60, Math.max(1, Math.round(asFiniteNumber(src.dailyGoalMinutes, 5)))),
  };
}

function normalizePhrase(raw: unknown, fallbackTime: number): PhraseItem | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== 'string' ||
    !raw.id.trim() ||
    typeof raw.english !== 'string' ||
    !raw.english.trim() ||
    typeof raw.japanese !== 'string' ||
    !raw.japanese.trim()
  ) {
    return null;
  }

  const createdAt = asFiniteNumber(raw.createdAt, fallbackTime);
  const source =
    typeof raw.source === 'string' && VALID_SOURCES.has(raw.source as PhraseItem['source'])
      ? (raw.source as PhraseItem['source'])
      : 'coach';

  return {
    id: raw.id.trim(),
    english: raw.english.trim(),
    japanese: raw.japanese.trim(),
    simpleAlternative:
      typeof raw.simpleAlternative === 'string' && raw.simpleAlternative.trim()
        ? raw.simpleAlternative.trim()
        : undefined,
    nuanceNote: typeof raw.nuanceNote === 'string' ? raw.nuanceNote.trim() : '',
    scenarioId:
      typeof raw.scenarioId === 'string' && raw.scenarioId.trim() ? raw.scenarioId.trim() : 'custom',
    scenarioTitleJa:
      typeof raw.scenarioTitleJa === 'string' && raw.scenarioTitleJa.trim()
        ? raw.scenarioTitleJa.trim()
        : '保存フレーズ',
    source,
    createdAt,
    lastReviewedAt:
      typeof raw.lastReviewedAt === 'number' && Number.isFinite(raw.lastReviewedAt)
        ? raw.lastReviewedAt
        : null,
    nextReviewAt: asFiniteNumber(raw.nextReviewAt, createdAt),
    reviewCount: Math.max(0, Math.floor(asFiniteNumber(raw.reviewCount, 0))),
    masteryLevel: asMasteryLevel(raw.masteryLevel),
    ...(isValidFsrsCard(raw.fsrs) ? { fsrs: raw.fsrs } : {}),
  };
}

function normalizeMessage(raw: unknown, fallbackTime: number): ChatMessage | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || typeof raw.text !== 'string') return null;

  const sender =
    raw.sender === 'user' || raw.sender === 'coach' || raw.sender === 'ai' ? raw.sender : 'ai';
  const mode = raw.mode === 'coach' ? 'coach' : 'roleplay';
  const inputKind = raw.inputKind === 'audio' || raw.inputKind === 'text' ? raw.inputKind : undefined;
  const detectedLanguage =
    raw.detectedLanguage === 'en' || raw.detectedLanguage === 'ja' || raw.detectedLanguage === 'mixed'
      ? raw.detectedLanguage
      : undefined;

  return {
    id: raw.id,
    sender,
    text: raw.text,
    japaneseTranslation:
      typeof raw.japaneseTranslation === 'string' ? raw.japaneseTranslation : undefined,
    timestamp: asFiniteNumber(raw.timestamp, fallbackTime),
    mode,
    inputKind,
    detectedLanguage,
    savedPhraseId: typeof raw.savedPhraseId === 'string' ? raw.savedPhraseId : undefined,
    grammarFeedback: isRecord(raw.grammarFeedback)
      ? (raw.grammarFeedback as ChatMessage['grammarFeedback'])
      : undefined,
    pronunciationFeedback: isRecord(raw.pronunciationFeedback)
      ? (raw.pronunciationFeedback as ChatMessage['pronunciationFeedback'])
      : undefined,
    coachAdvice: isRecord(raw.coachAdvice)
      ? (raw.coachAdvice as ChatMessage['coachAdvice'])
      : undefined,
  };
}

function normalizeSession(raw: unknown, fallbackTime: number): SessionRecord | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== 'string' ||
    !raw.id.trim() ||
    typeof raw.scenarioId !== 'string' ||
    !raw.scenarioId.trim() ||
    typeof raw.scenarioTitleJa !== 'string' ||
    !raw.scenarioTitleJa.trim() ||
    !Array.isArray(raw.messages)
  ) {
    return null;
  }

  const startedAt = asFiniteNumber(raw.startedAt, fallbackTime);
  const category =
    typeof raw.category === 'string' && VALID_CATEGORIES.has(raw.category as ScenarioCategory)
      ? (raw.category as ScenarioCategory)
      : 'daily';
  const level =
    typeof raw.level === 'string' && VALID_LEVELS.has(raw.level as DifficultyLevel)
      ? (raw.level as DifficultyLevel)
      : 'beginner';

  const messages = raw.messages
    .map((m) => normalizeMessage(m, startedAt))
    .filter((m): m is ChatMessage => m !== null);

  return {
    id: raw.id.trim(),
    scenarioId: raw.scenarioId.trim(),
    scenarioTitleJa: raw.scenarioTitleJa.trim(),
    category,
    level,
    startedAt,
    endedAt: asFiniteNumber(raw.endedAt, startedAt),
    messages,
    userTurnCount: Math.max(0, Math.floor(asFiniteNumber(raw.userTurnCount, 0))),
    coachHelpCount: Math.max(0, Math.floor(asFiniteNumber(raw.coachHelpCount, 0))),
    savedPhraseCount: Math.max(0, Math.floor(asFiniteNumber(raw.savedPhraseCount, 0))),
  };
}

function normalizeCustomScenario(raw: unknown, fallbackTime: number): Scenario | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== 'string' ||
    !raw.id.trim() ||
    typeof raw.titleJa !== 'string' ||
    !raw.titleJa.trim() ||
    typeof raw.openingMessageEn !== 'string' ||
    !raw.openingMessageEn.trim()
  ) {
    return null;
  }

  const category =
    typeof raw.category === 'string' && VALID_CATEGORIES.has(raw.category as ScenarioCategory)
      ? (raw.category as ScenarioCategory)
      : 'daily';
  const level =
    typeof raw.level === 'string' && VALID_LEVELS.has(raw.level as DifficultyLevel)
      ? (raw.level as DifficultyLevel)
      : 'beginner';
  const initialHints = Array.isArray(raw.initialHints)
    ? raw.initialHints
        .filter((h): h is Record<string, unknown> => isRecord(h))
        .map((h) => ({
          english: typeof h.english === 'string' ? h.english.trim() : '',
          japanese: typeof h.japanese === 'string' ? h.japanese.trim() : '',
        }))
        .filter((h) => h.english.length > 0 && h.japanese.length > 0)
        .slice(0, 3)
    : [];
  const warmupPhrases = Array.isArray(raw.warmupPhrases)
    ? raw.warmupPhrases
        .filter((w): w is Record<string, unknown> => isRecord(w))
        .map((w, idx) => ({
          id: typeof w.id === 'string' && w.id.trim() ? w.id.trim() : `${raw.id}-w${idx + 1}`,
          english: typeof w.english === 'string' ? w.english.trim() : '',
          japanese: typeof w.japanese === 'string' ? w.japanese.trim() : '',
          tipJa: typeof w.tipJa === 'string' ? w.tipJa.trim() : '',
        }))
        .filter((w) => w.english.length > 0 && w.japanese.length > 0)
        .slice(0, 4)
    : [];
  const missions = Array.isArray(raw.missions)
    ? raw.missions
        .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        .map((m) => m.trim())
        .slice(0, 3)
    : undefined;

  return {
    id: raw.id.trim(),
    titleJa: raw.titleJa.trim(),
    titleEn: typeof raw.titleEn === 'string' && raw.titleEn.trim() ? raw.titleEn.trim() : 'Custom Scenario',
    category,
    level,
    estimatedMinutes: Math.min(15, Math.max(1, Math.round(asFiniteNumber(raw.estimatedMinutes, 4)))),
    descriptionJa: typeof raw.descriptionJa === 'string' ? raw.descriptionJa.trim() : '',
    aiRole: typeof raw.aiRole === 'string' && raw.aiRole.trim() ? raw.aiRole.trim() : 'Friendly partner',
    aiPersonaPrompt:
      typeof raw.aiPersonaPrompt === 'string' ? raw.aiPersonaPrompt.trim() : 'Keep turns short and natural.',
    openingMessageEn: raw.openingMessageEn.trim(),
    openingMessageJa: typeof raw.openingMessageJa === 'string' ? raw.openingMessageJa.trim() : '',
    initialHints,
    warmupPhrases,
    missions,
    isCustom: true,
    createdAt: asFiniteNumber(raw.createdAt, fallbackTime),
  };
}

export function createBackupPayload(
  data: {
    phrases: PhraseItem[];
    sessions: SessionRecord[];
    customScenarios?: Scenario[];
    settings: AppSettings;
  },
  now = new Date()
): KoeTalkBackupV1 {
  const {
    geminiApiKey: _omitGemini,
    openaiApiKey: _omitOpenAi,
    customApiKey: _omitCustom,
    claudeApiKey: _omitClaude,
    googleDriveClientId: _omitDriveClientId,
    lastDriveSyncAt: _omitLastDriveSync,
    ...safePreferences
  } = data.settings;
  void _omitGemini;
  void _omitOpenAi;
  void _omitCustom;
  void _omitClaude;
  void _omitDriveClientId;
  void _omitLastDriveSync;

  return {
    schema: 'koetalk-backup',
    version: 1,
    exportedAt: now.toISOString(),
    phrases: data.phrases,
    sessions: data.sessions,
    ...(data.customScenarios ? { customScenarios: data.customScenarios } : {}),
    preferences: {
      aiProvider: safePreferences.aiProvider,
      geminiModel: safePreferences.geminiModel,
      openaiModel: safePreferences.openaiModel,
      customBaseUrl: safePreferences.customBaseUrl,
      customModel: safePreferences.customModel,
      customAudioMode: safePreferences.customAudioMode,
      customSttBaseUrl: safePreferences.customSttBaseUrl,
      customSttModel: safePreferences.customSttModel,
      claudeModel: safePreferences.claudeModel,
      driveSyncScope: safePreferences.driveSyncScope,
      speechRate: safePreferences.speechRate,
      ttsEngine: safePreferences.ttsEngine,
      aiTtsVoice: safePreferences.aiTtsVoice,
      customTtsBaseUrl: safePreferences.customTtsBaseUrl,
      customTtsModel: safePreferences.customTtsModel,
      showSubtitles: safePreferences.showSubtitles,
      showJapaneseTranslation: safePreferences.showJapaneseTranslation,
      autoPlayAiVoice: safePreferences.autoPlayAiVoice,
      pttInputMode: safePreferences.pttInputMode,
      reminderTime: safePreferences.reminderTime,
      dailyGoalMinutes: safePreferences.dailyGoalMinutes,
    },
  };
}

export function serializeBackup(
  data: {
    phrases: PhraseItem[];
    sessions: SessionRecord[];
    customScenarios?: Scenario[];
    settings: AppSettings;
  },
  now = new Date()
): string {
  return JSON.stringify(createBackupPayload(data, now), null, 2);
}

export function parseBackupJson(
  rawText: string
): { ok: true; data: KoeTalkBackupV1 } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: 'JSONファイルの形式が正しくありません。KoeTalkから書き出したファイルを選択してください。',
    };
  }

  if (!isRecord(parsed)) {
    return {
      ok: false,
      error: 'バックアップデータの構造が正しくありません。',
    };
  }

  if (parsed.schema !== 'koetalk-backup') {
    return {
      ok: false,
      error: 'KoeTalkのバックアップファイルではないようです（schema不一致）。',
    };
  }

  if (parsed.version !== 1) {
    return {
      ok: false,
      error: `未対応のバックアップバージョンです（version: ${String(parsed.version)}）。`,
    };
  }

  if (!Array.isArray(parsed.phrases) || !Array.isArray(parsed.sessions)) {
    return {
      ok: false,
      error: 'フレーズ帳または会話履歴のデータが見つかりません。',
    };
  }

  const fallbackTime = Date.now();
  const phrases = parsed.phrases
    .map((item) => normalizePhrase(item, fallbackTime))
    .filter((item): item is PhraseItem => item !== null);
  const sessions = parsed.sessions
    .map((item) => normalizeSession(item, fallbackTime))
    .filter((item): item is SessionRecord => item !== null);
  const customScenarios = Array.isArray(parsed.customScenarios)
    ? parsed.customScenarios
        .map((item) => normalizeCustomScenario(item, fallbackTime))
        .filter((item): item is Scenario => item !== null)
    : undefined;

  return {
    ok: true,
    data: {
      schema: 'koetalk-backup',
      version: 1,
      exportedAt:
        typeof parsed.exportedAt === 'string' && parsed.exportedAt
          ? parsed.exportedAt
          : new Date(fallbackTime).toISOString(),
      phrases,
      sessions,
      ...(customScenarios ? { customScenarios } : {}),
      preferences: pickPreferences(parsed.preferences),
    },
  };
}

function normalizePhraseKeyForMerge(english: string): string {
  return english.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function mergeRestoredPhrases(
  existing: PhraseItem[],
  incoming: PhraseItem[]
): { merged: PhraseItem[]; addedCount: number; updatedCount: number } {
  const merged = [...existing];
  let addedCount = 0;
  let updatedCount = 0;

  for (const item of incoming) {
    const key = normalizePhraseKeyForMerge(item.english);
    const idx = merged.findIndex((p) => normalizePhraseKeyForMerge(p.english) === key);
    if (idx === -1) {
      merged.push(item);
      addedCount += 1;
      continue;
    }

    const current = merged[idx];
    const currentReviewed = current.lastReviewedAt ?? -1;
    const incomingReviewed = item.lastReviewedAt ?? -1;
    const preferIncomingReview =
      incomingReviewed > currentReviewed ||
      (incomingReviewed === currentReviewed && item.reviewCount > current.reviewCount);

    const base = preferIncomingReview ? item : current;
    merged[idx] = {
      ...current,
      japanese: item.japanese || current.japanese,
      simpleAlternative: item.simpleAlternative || current.simpleAlternative,
      nuanceNote: item.nuanceNote || current.nuanceNote,
      lastReviewedAt: base.lastReviewedAt,
      nextReviewAt: base.nextReviewAt,
      reviewCount: base.reviewCount,
      masteryLevel: base.masteryLevel,
      fsrs: base.fsrs ?? current.fsrs ?? item.fsrs,
    };
    updatedCount += 1;
  }

  merged.sort((a, b) => b.createdAt - a.createdAt);
  return { merged, addedCount, updatedCount };
}

export function mergeRestoredSessions(
  existing: SessionRecord[],
  incoming: SessionRecord[]
): { merged: SessionRecord[]; addedCount: number } {
  const byId = new Map<string, SessionRecord>();
  for (const item of existing) {
    byId.set(item.id, item);
  }

  let addedCount = 0;
  for (const item of incoming) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
      addedCount += 1;
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) => b.startedAt - a.startedAt);
  return { merged, addedCount };
}

export function mergeRestoredCustomScenarios(
  existing: Scenario[],
  incoming: Scenario[]
): { merged: Scenario[]; addedCount: number } {
  const byId = new Map<string, Scenario>();
  for (const item of existing) {
    byId.set(item.id, item);
  }

  let addedCount = 0;
  for (const item of incoming) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
      addedCount += 1;
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  return { merged, addedCount };
}
