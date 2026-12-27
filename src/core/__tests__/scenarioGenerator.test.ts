import { describe, expect, it } from 'vitest';
import {
  mergeRestoredCustomScenarios,
  parseBackupJson,
  serializeBackup,
} from '../backup/backup';
import { DemoConversationClient } from '../gemini/demoClient';
import {
  buildFallbackCustomScenario,
  inferCategoryFromPrompt,
  normalizeGeneratedScenario,
} from '../scenarios/scenarioGenerator';
import { mergeSyncPayloads } from '../sync/driveSync';
import { DEFAULT_SETTINGS } from '../types';

describe('Custom scenario generator (Phase 5-2)', () => {
  it('infers categories and builds complete fallback scenarios from 1-line Japanese input', () => {
    expect(inferCategoryFromPrompt('来週の会議で納期を延ばしたい')).toBe('business');
    expect(inferCategoryFromPrompt('ホテルのエアコン修理をお願いする')).toBe('travel');
    expect(inferCategoryFromPrompt('最近観た映画について雑談する')).toBe('freetalk');
    expect(inferCategoryFromPrompt('美容室で髪の長さを相談する')).toBe('daily');

    const scenario = buildFallbackCustomScenario(
      { promptJa: '来週の会議で納期調整を切り出す', level: 'intermediate' },
      5000
    );
    expect(scenario.isCustom).toBe(true);
    expect(scenario.category).toBe('business');
    expect(scenario.level).toBe('intermediate');
    expect(scenario.initialHints).toHaveLength(3);
    expect(scenario.warmupPhrases).toHaveLength(3);
    expect(scenario.missions).toHaveLength(3);
  });

  it('normalizes partial AI output safely without losing required fields', () => {
    const normalized = normalizeGeneratedScenario(
      {
        titleJa: '病院で症状を伝える',
        titleEn: 'Visiting a Clinic',
        category: 'daily',
        openingMessageEn: 'Hello, what brings you in today?',
        openingMessageJa: 'こんにちは、今日はどのような症状ですか？',
        initialHints: [{ english: 'I have a slight fever.', japanese: '少し熱があります。' }],
      },
      { promptJa: '病院で風邪の症状を説明する', level: 'beginner' },
      7000
    );

    expect(normalized.titleJa).toBe('病院で症状を伝える');
    expect(normalized.openingMessageEn).toBe('Hello, what brings you in today?');
    expect(normalized.initialHints.length).toBeGreaterThanOrEqual(2);
    expect(normalized.warmupPhrases.length).toBeGreaterThanOrEqual(2);
    expect(normalized.missions?.length).toBe(3);
    expect(normalized.isCustom).toBe(true);
  });

  it('generates scenarios via DemoConversationClient and preserves them across backup and Drive sync', async () => {
    const client = new DemoConversationClient();
    const custom = await client.generateScenario({
      promptJa: '海外ホテルでエアコン修理を頼む',
      level: 'beginner',
    });

    const json = serializeBackup({
      phrases: [],
      sessions: [],
      customScenarios: [custom],
      settings: DEFAULT_SETTINGS,
    });
    const parsed = parseBackupJson(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.customScenarios).toHaveLength(1);
    expect(parsed.data.customScenarios?.[0].titleJa).toBe(custom.titleJa);

    const other = buildFallbackCustomScenario(
      { promptJa: '趣味の音楽について語る', level: 'beginner' },
      (custom.createdAt ?? 0) + 10000
    );
    const merged = mergeRestoredCustomScenarios([custom], [custom, other]);
    expect(merged.addedCount).toBe(1);
    expect(merged.merged.map((s) => s.id)).toEqual([other.id, custom.id]);

    const synced = mergeSyncPayloads(
      { ...parsed.data, customScenarios: [custom] },
      { ...parsed.data, customScenarios: [other] }
    );
    expect(synced.merged.customScenarios).toHaveLength(2);
  });
});
