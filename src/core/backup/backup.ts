import { isValidFsrsCard } from '../phrasebook/fsrs';
import {
  applyTombstonesToEntities,
  createEmptyTombstones,
  hasAnyTombstones,
  mergeTombstones,
  normalizeTombstones,
  pruneTombstones,
} from './tombstones';
import type {
  AppSettings,
  ChatMessage,
  DeletionTombstones,
  DifficultyLevel,
  PhraseItem,
  Scenario,
  ScenarioCategory,
  SessionRecord,
} from '../types';
import { APP_VERSION } from '../version';

export const SECRET_SETTING_KEYS = [
  'geminiApiKey',
  'openaiApiKey',
  'customApiKey',
  'claudeApiKey',
  'googleDriveClientId',
  'lastDriveSyncAt',
] as const;

export type BackupPreferences = Omit<AppSettings, (typeof SECRET_SETTING_KEYS)[number]>;

export const CURRENT_BACKUP_SCHEMA = 'lingopace-backup' as const;
export const LEGACY_BACKUP_SCHEMA = 'koetalk-backup' as const;
export type BackupSchemaId = typeof CURRENT_BACKUP_SCHEMA | typeof LEGACY_BACKUP_SCHEMA;
const VALID_BACKUP_SCHEMAS = new Set<string>([CURRENT_BACKUP_SCHEMA, LEGACY_BACKUP_SCHEMA]);

export type LingoPaceBackupV1 = {
  schema: BackupSchemaId;
  version: 1;
  appVersion?: string;
  exportedAt: string;
  phrases: PhraseItem[];
  sessions: SessionRecord[];
  customScenarios?: Scenario[];
  tombstones?: DeletionTombstones;
  preferences: BackupPreferences;
};

export type KoeTalkBackupV1 = LingoPaceBackupV1;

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

export function pickPartialPreferences(raw: unknown): Partial<BackupPreferences> {
  if (!isRecord(raw)) return {};
  const result: Partial<BackupPreferences> = {};

  if (
    typeof raw.aiProvider === 'string' &&
    VALID_PROVIDERS.has(raw.aiProvider as AppSettings['aiProvider'])
  ) {
    result.aiProvider = raw.aiProvider as AppSettings['aiProvider'];
  }
  if (typeof raw.geminiModel === 'string' && raw.geminiModel.trim()) {
    result.geminiModel = raw.geminiModel.trim();
  }
  if (typeof raw.openaiModel === 'string' && raw.openaiModel.trim()) {
    result.openaiModel = raw.openaiModel.trim();
  }
  if (typeof raw.customBaseUrl === 'string') {
    result.customBaseUrl = raw.customBaseUrl.trim();
  }
  if (typeof raw.customModel === 'string') {
    result.customModel = raw.customModel.trim();
  }
  if (raw.customAudioMode === 'native_audio' || raw.customAudioMode === 'transcribe_then_chat') {
    result.customAudioMode = raw.customAudioMode;
  }
  if (typeof raw.customSttBaseUrl === 'string') {
    result.customSttBaseUrl = raw.customSttBaseUrl.trim();
  }
  if (typeof raw.customSttModel === 'string' && raw.customSttModel.trim()) {
    result.customSttModel = raw.customSttModel.trim();
  }
  if (typeof raw.claudeModel === 'string' && raw.claudeModel.trim()) {
    result.claudeModel = raw.claudeModel.trim();
  }
  if (raw.driveSyncScope === 'file' || raw.driveSyncScope === 'appdata') {
    result.driveSyncScope = raw.driveSyncScope;
  }
  if (typeof raw.speechRate === 'number' && Number.isFinite(raw.speechRate)) {
    result.speechRate = Math.min(1.5, Math.max(0.6, raw.speechRate));
  }
  if (raw.ttsEngine === 'ai' || raw.ttsEngine === 'browser') {
    result.ttsEngine = raw.ttsEngine;
  }
  if (typeof raw.ttsAudioPrewarm === 'boolean') {
    result.ttsAudioPrewarm = raw.ttsAudioPrewarm;
  }
  if (typeof raw.aiTtsVoice === 'string' && raw.aiTtsVoice.trim()) {
    result.aiTtsVoice = raw.aiTtsVoice.trim();
  }
  if (typeof raw.customTtsBaseUrl === 'string') {
    result.customTtsBaseUrl = raw.customTtsBaseUrl.trim();
  }
  if (typeof raw.customTtsModel === 'string' && raw.customTtsModel.trim()) {
    result.customTtsModel = raw.customTtsModel.trim();
  }
  if (typeof raw.showSubtitles === 'boolean') {
    result.showSubtitles = raw.showSubtitles;
  }
  if (typeof raw.showJapaneseTranslation === 'boolean') {
    result.showJapaneseTranslation = raw.showJapaneseTranslation;
  }
  if (typeof raw.autoPlayAiVoice === 'boolean') {
    result.autoPlayAiVoice = raw.autoPlayAiVoice;
  }
  if (raw.pttInputMode === 'toggle' || raw.pttInputMode === 'hold') {
    result.pttInputMode = raw.pttInputMode;
  }
  if (typeof raw.reminderTime === 'string' && /^\d{1,2}:\d{2}$/.test(raw.reminderTime.trim())) {
    result.reminderTime = raw.reminderTime.trim();
  }
  if (typeof raw.dailyGoalMinutes === 'number' && Number.isFinite(raw.dailyGoalMinutes)) {
    result.dailyGoalMinutes = Math.min(60, Math.max(1, Math.round(raw.dailyGoalMinutes)));
  }

  return result;
}

function pickPreferences(raw: unknown): BackupPreferences {
  const partial = pickPartialPreferences(raw);

  return {
    aiProvider: partial.aiProvider ?? 'gemini',
    geminiModel: partial.geminiModel ?? 'gemini-3.5-flash-lite',
    openaiModel: partial.openaiModel ?? 'gpt-4o-mini',
    customBaseUrl: partial.customBaseUrl ?? '',
    customModel: partial.customModel ?? '',
    customAudioMode: partial.customAudioMode ?? 'transcribe_then_chat',
    customSttBaseUrl: partial.customSttBaseUrl ?? '',
    customSttModel: partial.customSttModel ?? 'whisper-1',
    claudeModel: partial.claudeModel ?? 'claude-sonnet-4-20250514',
    driveSyncScope: partial.driveSyncScope ?? 'appdata',
    speechRate: partial.speechRate ?? 0.95,
    ttsEngine: partial.ttsEngine ?? 'browser',
    ttsAudioPrewarm: partial.ttsAudioPrewarm ?? false,
    aiTtsVoice: partial.aiTtsVoice ?? 'auto',
    customTtsBaseUrl: partial.customTtsBaseUrl ?? '',
    customTtsModel: partial.customTtsModel ?? 'tts-1',
    showSubtitles: partial.showSubtitles ?? true,
    showJapaneseTranslation: partial.showJapaneseTranslation ?? true,
    autoPlayAiVoice: partial.autoPlayAiVoice ?? true,
    pttInputMode: partial.pttInputMode ?? 'hold',
    reminderTime: partial.reminderTime ?? '21:00',
    dailyGoalMinutes: partial.dailyGoalMinutes ?? 5,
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
    ...(raw.reviewKind === 'reaction' || raw.reviewKind === 'translate'
      ? { reviewKind: raw.reviewKind }
      : {}),
    ...(typeof raw.promptEn === 'string' && raw.promptEn.trim()
      ? { promptEn: raw.promptEn.trim() }
      : {}),
    createdAt,
    lastReviewedAt:
      typeof raw.lastReviewedAt === 'number' && Number.isFinite(raw.lastReviewedAt)
        ? raw.lastReviewedAt
        : null,
    nextReviewAt: asFiniteNumber(raw.nextReviewAt, createdAt),
    reviewCount: Math.max(0, Math.floor(asFiniteNumber(raw.reviewCount, 0))),
    masteryLevel: asMasteryLevel(raw.masteryLevel),
    ...(isValidFsrsCard(raw.fsrs) ? { fsrs: raw.fsrs } : {}),
    ...(typeof raw.contentUpdatedAt === 'number' && Number.isFinite(raw.contentUpdatedAt) && raw.contentUpdatedAt > 0
      ? { contentUpdatedAt: raw.contentUpdatedAt }
      : {}),
    ...(typeof raw.polishedAt === 'number' && Number.isFinite(raw.polishedAt) && raw.polishedAt > 0
      ? { polishedAt: raw.polishedAt }
      : {}),
    ...(typeof raw.polishedByModel === 'string' && raw.polishedByModel.trim()
      ? { polishedByModel: raw.polishedByModel.trim() }
      : {}),
    ...(typeof raw.createdByModel === 'string' && raw.createdByModel.trim()
      ? { createdByModel: raw.createdByModel.trim() }
      : {}),
    ...(typeof raw.restoredAt === 'number' && Number.isFinite(raw.restoredAt) && raw.restoredAt > 0
      ? { restoredAt: raw.restoredAt }
      : {}),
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
    ...(typeof raw.restoredAt === 'number' && Number.isFinite(raw.restoredAt) && raw.restoredAt > 0
      ? { restoredAt: raw.restoredAt }
      : {}),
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
    ...(typeof raw.contentUpdatedAt === 'number' && Number.isFinite(raw.contentUpdatedAt) && raw.contentUpdatedAt > 0
      ? { contentUpdatedAt: raw.contentUpdatedAt }
      : {}),
    ...(typeof raw.createdByModel === 'string' && raw.createdByModel.trim()
      ? { createdByModel: raw.createdByModel.trim() }
      : {}),
    ...(typeof raw.polishedAt === 'number' && Number.isFinite(raw.polishedAt) && raw.polishedAt > 0
      ? { polishedAt: raw.polishedAt }
      : {}),
    ...(typeof raw.polishedByModel === 'string' && raw.polishedByModel.trim()
      ? { polishedByModel: raw.polishedByModel.trim() }
      : {}),
    ...(typeof raw.restoredAt === 'number' && Number.isFinite(raw.restoredAt) && raw.restoredAt > 0
      ? { restoredAt: raw.restoredAt }
      : {}),
  };
}

export function createBackupPayload(
  data: {
    phrases: PhraseItem[];
    sessions: SessionRecord[];
    customScenarios?: Scenario[];
    tombstones?: DeletionTombstones;
    settings: AppSettings;
  },
  now = new Date()
): LingoPaceBackupV1 {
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

  const prunedTombstones = data.tombstones
    ? pruneTombstones(data.tombstones, now.getTime())
    : undefined;

  return {
    schema: CURRENT_BACKUP_SCHEMA,
    version: 1,
    appVersion: APP_VERSION,
    exportedAt: now.toISOString(),
    phrases: data.phrases,
    sessions: data.sessions,
    ...(data.customScenarios ? { customScenarios: data.customScenarios } : {}),
    ...(prunedTombstones && hasAnyTombstones(prunedTombstones)
      ? { tombstones: prunedTombstones }
      : {}),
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
      ttsAudioPrewarm: safePreferences.ttsAudioPrewarm,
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
    tombstones?: DeletionTombstones;
    settings: AppSettings;
  },
  now = new Date()
): string {
  return JSON.stringify(createBackupPayload(data, now), null, 2);
}

export type ParsedBackupResult =
  | { ok: true; data: LingoPaceBackupV1; explicitPreferences: Partial<BackupPreferences> }
  | { ok: false; error: string };

export function parseBackupJson(rawText: string): ParsedBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: 'JSONファイルの形式が正しくありません。LingoPace（旧KoeTalk）から書き出したファイルを選択してください。',
    };
  }

  if (!isRecord(parsed)) {
    return {
      ok: false,
      error: 'バックアップデータの構造が正しくありません。',
    };
  }

  if (typeof parsed.schema !== 'string' || !VALID_BACKUP_SCHEMAS.has(parsed.schema)) {
    return {
      ok: false,
      error: 'LingoPace（旧KoeTalk）のバックアップファイルではないようです（schema不一致）。',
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
  const tombstones = parsed.tombstones ? normalizeTombstones(parsed.tombstones) : undefined;
  const appVersion =
    typeof parsed.appVersion === 'string' && parsed.appVersion.trim()
      ? parsed.appVersion.trim()
      : undefined;

  return {
    ok: true,
    data: {
      schema: CURRENT_BACKUP_SCHEMA,
      version: 1,
      ...(appVersion ? { appVersion } : {}),
      exportedAt:
        typeof parsed.exportedAt === 'string' && parsed.exportedAt
          ? parsed.exportedAt
          : new Date(fallbackTime).toISOString(),
      phrases,
      sessions,
      ...(customScenarios ? { customScenarios } : {}),
      ...(tombstones && hasAnyTombstones(tombstones) ? { tombstones } : {}),
      preferences: pickPreferences(parsed.preferences),
    },
    explicitPreferences: pickPartialPreferences(parsed.preferences),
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
    let idx = merged.findIndex((p) => p.id === item.id);
    if (idx === -1) {
      const key = normalizePhraseKeyForMerge(item.english);
      idx = merged.findIndex((p) => normalizePhraseKeyForMerge(p.english) === key);
    }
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

    const primary = preferIncomingReview ? item : current;
    const secondary = preferIncomingReview ? current : item;

    const currentContentTs = current.contentUpdatedAt ?? 0;
    const incomingContentTs = item.contentUpdatedAt ?? 0;
    const hasDistinctContentTimestamp = currentContentTs !== incomingContentTs;
    const contentPrimary = hasDistinctContentTimestamp
      ? incomingContentTs > currentContentTs
        ? item
        : current
      : primary;
    const contentSecondary = hasDistinctContentTimestamp
      ? incomingContentTs > currentContentTs
        ? current
        : item
      : secondary;

    const reviewKind = contentPrimary.reviewKind ?? contentSecondary.reviewKind;
    const promptEn = contentPrimary.promptEn || contentSecondary.promptEn;
    const simpleAlternative =
      contentPrimary.simpleAlternative || contentSecondary.simpleAlternative;
    const maxContentUpdatedAt = Math.max(currentContentTs, incomingContentTs);
    const maxRestoredAt = Math.max(current.restoredAt ?? 0, item.restoredAt ?? 0);

    const currentPolishedAt = current.polishedAt ?? 0;
    const incomingPolishedAt = item.polishedAt ?? 0;
    const polishedWinner = incomingPolishedAt >= currentPolishedAt && incomingPolishedAt > 0
      ? item
      : current;
    const createdByModel = current.createdByModel ?? item.createdByModel;

    merged[idx] = {
      ...current,
      english: hasDistinctContentTimestamp ? contentPrimary.english : current.english,
      japanese: contentPrimary.japanese || contentSecondary.japanese,
      ...(simpleAlternative ? { simpleAlternative } : {}),
      nuanceNote: contentPrimary.nuanceNote || contentSecondary.nuanceNote,
      ...(reviewKind ? { reviewKind } : {}),
      ...(promptEn ? { promptEn } : {}),
      ...(maxContentUpdatedAt > 0 ? { contentUpdatedAt: maxContentUpdatedAt } : {}),
      ...(maxRestoredAt > 0 ? { restoredAt: maxRestoredAt } : {}),
      ...(polishedWinner.polishedAt ? { polishedAt: polishedWinner.polishedAt } : {}),
      ...(polishedWinner.polishedByModel
        ? { polishedByModel: polishedWinner.polishedByModel }
        : {}),
      ...(createdByModel ? { createdByModel } : {}),
      createdAt: Math.min(current.createdAt, item.createdAt),
      lastReviewedAt: primary.lastReviewedAt,
      nextReviewAt: primary.nextReviewAt,
      reviewCount: primary.reviewCount,
      masteryLevel: primary.masteryLevel,
      fsrs: primary.fsrs ?? secondary.fsrs,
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
    const current = byId.get(item.id);
    if (!current) {
      byId.set(item.id, item);
      addedCount += 1;
      continue;
    }
    if ((item.restoredAt ?? 0) > (current.restoredAt ?? 0)) {
      byId.set(item.id, { ...current, restoredAt: item.restoredAt });
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) => b.startedAt - a.startedAt);
  return { merged, addedCount };
}

export function mergeRestoredCustomScenarios(
  existing: Scenario[],
  incoming: Scenario[]
): { merged: Scenario[]; addedCount: number; updatedCount: number } {
  const byId = new Map<string, Scenario>();
  for (const item of existing) {
    byId.set(item.id, item);
  }

  let addedCount = 0;
  let updatedCount = 0;
  for (const item of incoming) {
    const current = byId.get(item.id);
    if (!current) {
      byId.set(item.id, item);
      addedCount += 1;
      continue;
    }

    const currentUpdated = current.contentUpdatedAt ?? current.polishedAt ?? 0;
    const incomingUpdated = item.contentUpdatedAt ?? item.polishedAt ?? 0;
    const maxRestoredAt = Math.max(current.restoredAt ?? 0, item.restoredAt ?? 0);
    if (incomingUpdated > currentUpdated) {
      const createdAt = Math.min(
        current.createdAt ?? item.createdAt ?? 0,
        item.createdAt ?? current.createdAt ?? 0
      );
      byId.set(item.id, {
        ...current,
        ...item,
        ...(createdAt > 0 ? { createdAt } : {}),
        ...(maxRestoredAt > 0 ? { restoredAt: maxRestoredAt } : {}),
        createdByModel: current.createdByModel ?? item.createdByModel,
      });
      updatedCount += 1;
    } else if (maxRestoredAt > (current.restoredAt ?? 0)) {
      byId.set(item.id, { ...current, restoredAt: maxRestoredAt });
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  return { merged, addedCount, updatedCount };
}

export type BackupImportItem = {
  data: LingoPaceBackupV1;
  explicitPreferences?: Partial<BackupPreferences>;
};

export type MergeBackupBatchResult = {
  phrases: PhraseItem[];
  sessions: SessionRecord[];
  customScenarios: Scenario[];
  tombstones: DeletionTombstones;
  mergedPreferencesPatch: Partial<BackupPreferences>;
  addedPhrases: number;
  updatedPhrases: number;
  addedSessions: number;
  addedCustomScenarios: number;
  deletedPhrases: number;
  deletedSessions: number;
  deletedCustomScenarios: number;
  fileCount: number;
};

export function mergeBackupBatch(
  current: {
    phrases: PhraseItem[];
    sessions: SessionRecord[];
    customScenarios: Scenario[];
    tombstones?: DeletionTombstones;
  },
  backups: BackupImportItem[],
  now = Date.now()
): MergeBackupBatchResult {
  const sortedBackups = [...backups].sort((a, b) => {
    const aTs = Date.parse(a.data.exportedAt) || 0;
    const bTs = Date.parse(b.data.exportedAt) || 0;
    return aTs - bTs;
  });

  const existingPhraseIds = new Set(current.phrases.map((phrase) => phrase.id));
  const existingPhraseKeys = new Set(
    current.phrases.map((phrase) => normalizePhraseKeyForMerge(phrase.english))
  );
  const existingSessionIds = new Set(current.sessions.map((session) => session.id));
  const existingScenarioIds = new Set(current.customScenarios.map((scenario) => scenario.id));
  const updatedExistingPhraseIds = new Set<string>();

  let phrases = current.phrases;
  let sessions = current.sessions;
  let customScenarios = current.customScenarios;
  let tombstones = current.tombstones ?? createEmptyTombstones();
  let mergedPreferencesPatch: Partial<BackupPreferences> = {};

  for (const item of sortedBackups) {
    for (const phrase of item.data.phrases) {
      const key = normalizePhraseKeyForMerge(phrase.english);
      if (existingPhraseIds.has(phrase.id) || existingPhraseKeys.has(key)) {
        updatedExistingPhraseIds.add(existingPhraseIds.has(phrase.id) ? phrase.id : key);
      }
    }

    phrases = mergeRestoredPhrases(phrases, item.data.phrases).merged;
    sessions = mergeRestoredSessions(sessions, item.data.sessions).merged;
    customScenarios = mergeRestoredCustomScenarios(
      customScenarios,
      item.data.customScenarios ?? []
    ).merged;
    tombstones = mergeTombstones(tombstones, item.data.tombstones, now);

    const partialPrefs =
      item.explicitPreferences ?? pickPartialPreferences(item.data.preferences);
    mergedPreferencesPatch = { ...mergedPreferencesPatch, ...partialPrefs };
  }

  const applied = applyTombstonesToEntities({
    phrases,
    sessions,
    customScenarios,
    tombstones,
    now,
  });

  const addedPhrases = applied.phrases.filter(
    (p) => !existingPhraseIds.has(p.id) && !existingPhraseKeys.has(normalizePhraseKeyForMerge(p.english))
  ).length;
  const addedSessions = applied.sessions.filter((s) => !existingSessionIds.has(s.id)).length;
  const addedCustomScenarios = applied.customScenarios.filter(
    (s) => !existingScenarioIds.has(s.id)
  ).length;

  return {
    phrases: applied.phrases,
    sessions: applied.sessions,
    customScenarios: applied.customScenarios,
    tombstones: applied.tombstones,
    mergedPreferencesPatch,
    addedPhrases,
    updatedPhrases: updatedExistingPhraseIds.size,
    addedSessions,
    addedCustomScenarios,
    deletedPhrases: applied.deletedPhrases,
    deletedSessions: applied.deletedSessions,
    deletedCustomScenarios: applied.deletedCustomScenarios,
    fileCount: backups.length,
  };
}

export function prepareRestoreSnapshot(
  backup: LingoPaceBackupV1,
  now = Date.now()
): {
  phrases: PhraseItem[];
  sessions: SessionRecord[];
  customScenarios: Scenario[];
  tombstones: DeletionTombstones;
} {
  const dedupPhrases = mergeRestoredPhrases([], backup.phrases).merged.map((item) => ({
    ...item,
    restoredAt: now,
  }));
  const dedupSessions = mergeRestoredSessions([], backup.sessions).merged.map((item) => ({
    ...item,
    restoredAt: now,
  }));
  const dedupScenarios = mergeRestoredCustomScenarios([], backup.customScenarios ?? []).merged.map(
    (item) => ({
      ...item,
      restoredAt: now,
    })
  );

  return {
    phrases: dedupPhrases,
    sessions: dedupSessions,
    customScenarios: dedupScenarios,
    tombstones: createEmptyTombstones(),
  };
}
