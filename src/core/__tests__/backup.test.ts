import { describe, expect, it } from 'vitest';
import {
  SECRET_SETTING_KEYS,
  mergeBackupBatch,
  mergeRestoredCustomScenarios,
  mergeRestoredPhrases,
  mergeRestoredSessions,
  parseBackupJson,
  serializeBackup,
} from '../backup/backup';
import {
  createEmptyTombstones,
  recordPhraseDeletion,
  recordSessionDeletion,
} from '../backup/tombstones';
import { mergeSyncPayloads } from '../sync/driveSync';
import { DEFAULT_SETTINGS, type PhraseItem, type Scenario, type SessionRecord } from '../types';
import { APP_VERSION } from '../version';

const samplePhrase: PhraseItem = {
  id: 'p-1',
  english: 'Could I switch to oat milk?',
  japanese: 'オーツミルクに変更できますか？',
  simpleAlternative: 'Oat milk, please.',
  nuanceNote: 'switch to 〜 が便利です。',
  scenarioId: 'cafe-order',
  scenarioTitleJa: 'カフェでカスタマイズ注文',
  source: 'coach',
  createdAt: 1000,
  lastReviewedAt: null,
  nextReviewAt: 1000,
  reviewCount: 0,
  masteryLevel: 0,
};

const sampleSession: SessionRecord = {
  id: 's-1',
  scenarioId: 'cafe-order',
  scenarioTitleJa: 'カフェでカスタマイズ注文',
  category: 'daily',
  level: 'beginner',
  startedAt: 2000,
  endedAt: 5000,
  messages: [
    {
      id: 'm-1',
      sender: 'ai',
      text: 'Hi there!',
      timestamp: 2000,
      mode: 'roleplay',
    },
  ],
  userTurnCount: 1,
  coachHelpCount: 0,
  savedPhraseCount: 1,
};

describe('Local JSON backup & restore', () => {
  it('excludes all API keys completely from serialized backup JSON', () => {
    const secrets = {
      geminiApiKey: 'AIzaSECRET_GEMINI_12345',
      openaiApiKey: 'sk-SECRET_OPENAI_12345',
      customApiKey: 'tok-SECRET_CUSTOM_12345',
      claudeApiKey: 'sk-ant-SECRET_CLAUDE_12345',
      googleDriveClientId: '12345-secret.apps.googleusercontent.com',
      lastDriveSyncAt: '2026-12-26T09:00:00.000Z',
    };
    const json = serializeBackup(
      {
        phrases: [samplePhrase],
        sessions: [sampleSession],
        settings: {
          ...DEFAULT_SETTINGS,
          ...secrets,
          speechRate: 0.9,
          showSubtitles: false,
        },
      },
      new Date('2026-12-26T10:00:00.000Z')
    );

    for (const key of SECRET_SETTING_KEYS) {
      expect(json).not.toContain(key);
      expect(json).not.toContain(secrets[key]);
    }

    const parsed = parseBackupJson(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.data.schema).toBe('lingopace-backup');
    expect(parsed.data.version).toBe(1);
    expect(parsed.data.appVersion).toBe(APP_VERSION);
    expect(parsed.data.phrases).toHaveLength(1);
    expect(parsed.data.sessions).toHaveLength(1);
    expect(parsed.data.preferences.speechRate).toBe(0.9);
    expect(parsed.data.preferences.showSubtitles).toBe(false);
    for (const key of SECRET_SETTING_KEYS) {
      expect(key in parsed.data.preferences).toBe(false);
    }
  });

  it('ignores injected API keys and rejects malformed or wrong-schema payloads', () => {
    const withInjectedKey = JSON.stringify({
      schema: 'koetalk-backup',
      version: 1,
      exportedAt: '2026-12-26T10:00:00.000Z',
      phrases: [samplePhrase],
      sessions: [],
      preferences: {
        geminiApiKey: 'AIzaEVIL_KEY',
        openaiApiKey: 'sk-EVIL',
        customApiKey: 'tok-EVIL',
        claudeApiKey: 'sk-ant-EVIL',
        geminiModel: 'gemini-3.8-flash',
        speechRate: 1.0,
      },
    });

    const parsed = parseBackupJson(withInjectedKey);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect('geminiApiKey' in parsed.data.preferences).toBe(false);
      expect('openaiApiKey' in parsed.data.preferences).toBe(false);
      expect('customApiKey' in parsed.data.preferences).toBe(false);
      expect('claudeApiKey' in parsed.data.preferences).toBe(false);
      expect(parsed.data.preferences.geminiModel).toBe('gemini-3.8-flash');
    }

    expect(parseBackupJson('{broken json').ok).toBe(false);
    expect(parseBackupJson(JSON.stringify({ schema: 'other-app', version: 1 })).ok).toBe(false);
    expect(
      parseBackupJson(
        JSON.stringify({ schema: 'koetalk-backup', version: 99, phrases: [], sessions: [] })
      ).ok
    ).toBe(false);
  });

  it('merges restored phrases and sessions without creating duplicates', () => {
    const incomingPhrase: PhraseItem = {
      ...samplePhrase,
      id: 'p-2',
      english: '  could i switch to oat milk? ',
    };
    const newPhrase: PhraseItem = {
      ...samplePhrase,
      id: 'p-3',
      english: 'To go, please.',
      japanese: 'テイクアウトでお願いします。',
      createdAt: 3000,
    };

    const phraseResult = mergeRestoredPhrases([samplePhrase], [incomingPhrase, newPhrase]);
    expect(phraseResult.addedCount).toBe(1);
    expect(phraseResult.updatedCount).toBe(1);
    expect(phraseResult.merged).toHaveLength(2);

    const newSession: SessionRecord = {
      ...sampleSession,
      id: 's-2',
      startedAt: 9000,
    };
    const sessionResult = mergeRestoredSessions([sampleSession], [sampleSession, newSession]);
    expect(sessionResult.addedCount).toBe(1);
    expect(sessionResult.merged.map((s) => s.id)).toEqual(['s-2', 's-1']);
  });

  it('parses legacy backup JSON without filling defaults into explicitPreferences', () => {
    const legacyJson = JSON.stringify({
      schema: 'koetalk-backup',
      version: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      phrases: [samplePhrase],
      sessions: [],
      preferences: {
        speechRate: 0.8,
        showSubtitles: false,
        geminiApiKey: 'AIzaSHOULD_BE_IGNORED',
      },
    });

    const parsed = parseBackupJson(legacyJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.data.appVersion).toBeUndefined();
    expect(parsed.data.customScenarios).toBeUndefined();
    expect(parsed.explicitPreferences).toEqual({
      speechRate: 0.8,
      showSubtitles: false,
    });
    expect('ttsEngine' in parsed.explicitPreferences).toBe(false);
    expect('ttsAudioPrewarm' in parsed.explicitPreferences).toBe(false);
    expect('aiProvider' in parsed.explicitPreferences).toBe(false);
    expect('dailyGoalMinutes' in parsed.explicitPreferences).toBe(false);
    expect('reminderTime' in parsed.explicitPreferences).toBe(false);
    expect('geminiApiKey' in parsed.explicitPreferences).toBe(false);

    const withPrewarm = parseBackupJson(
      serializeBackup({
        phrases: [samplePhrase],
        sessions: [],
        settings: { ...DEFAULT_SETTINGS, ttsAudioPrewarm: true },
      })
    );
    expect(withPrewarm.ok).toBe(true);
    if (withPrewarm.ok) {
      expect(withPrewarm.data.preferences.ttsAudioPrewarm).toBe(true);
      expect(withPrewarm.explicitPreferences.ttsAudioPrewarm).toBe(true);
    }
  });

  it('prefers newer review text and metadata while keeping earliest createdAt and fallback text', () => {
    const olderReview: PhraseItem = {
      ...samplePhrase,
      id: 'p-old-review',
      japanese: 'オーツミルクにできますか？（旧）',
      simpleAlternative: 'Oat milk, please.',
      nuanceNote: '古いメモ',
      createdAt: 1000,
      lastReviewedAt: 2000,
      nextReviewAt: 3000,
      reviewCount: 1,
      masteryLevel: 1,
    };
    const newerReview: PhraseItem = {
      ...samplePhrase,
      id: 'p-new-review',
      japanese: 'オーツミルクに変更できますか？（新）',
      simpleAlternative: undefined,
      nuanceNote: '新しいメモ',
      createdAt: 5000,
      lastReviewedAt: 9000,
      nextReviewAt: 19000,
      reviewCount: 3,
      masteryLevel: 2,
      fsrs: {
        stability: 4.5,
        difficulty: 5.0,
        elapsedDays: 2,
        scheduledDays: 4,
        reps: 3,
        lapses: 0,
        state: 'review',
      },
    };

    const incomingIsOlder = mergeRestoredPhrases([newerReview], [olderReview]);
    expect(incomingIsOlder.updatedCount).toBe(1);
    expect(incomingIsOlder.merged[0].japanese).toBe('オーツミルクに変更できますか？（新）');
    expect(incomingIsOlder.merged[0].nuanceNote).toBe('新しいメモ');
    expect(incomingIsOlder.merged[0].simpleAlternative).toBe('Oat milk, please.');
    expect(incomingIsOlder.merged[0].createdAt).toBe(1000);
    expect(incomingIsOlder.merged[0].reviewCount).toBe(3);
    expect(incomingIsOlder.merged[0].fsrs?.stability).toBe(4.5);

    const incomingIsNewer = mergeRestoredPhrases([olderReview], [newerReview]);
    expect(incomingIsNewer.updatedCount).toBe(1);
    expect(incomingIsNewer.merged[0].japanese).toBe('オーツミルクに変更できますか？（新）');
    expect(incomingIsNewer.merged[0].nuanceNote).toBe('新しいメモ');
    expect(incomingIsNewer.merged[0].simpleAlternative).toBe('Oat milk, please.');
    expect(incomingIsNewer.merged[0].createdAt).toBe(1000);
    expect(incomingIsNewer.merged[0].reviewCount).toBe(3);
    expect(incomingIsNewer.merged[0].fsrs?.stability).toBe(4.5);
  });

  it('merges multiple cross-version backups in chronological order with accurate counts and partial prefs', () => {
    const customScenarioA: Scenario = {
      id: 'cs-1',
      titleJa: '病院の受付',
      titleEn: 'Clinic Reception',
      category: 'daily',
      level: 'beginner',
      estimatedMinutes: 3,
      descriptionJa: '受付での会話',
      aiRole: 'Receptionist',
      aiPersonaPrompt: 'Be polite.',
      openingMessageEn: 'How can I help you?',
      openingMessageJa: 'ご用件は何ですか？',
      initialHints: [],
      warmupPhrases: [],
      isCustom: true,
      createdAt: 4000,
    };
    const customScenarioB: Scenario = {
      ...customScenarioA,
      id: 'cs-2',
      titleJa: 'タクシー予約',
      titleEn: 'Book a Taxi',
      createdAt: 8000,
    };

    const currentPhrase: PhraseItem = {
      ...samplePhrase,
      id: 'p-cur',
      lastReviewedAt: 2000,
      reviewCount: 1,
      masteryLevel: 1,
    };
    const oldBackup = parseBackupJson(
      JSON.stringify({
        schema: 'koetalk-backup',
        version: 1,
        exportedAt: '2026-12-01T00:00:00.000Z',
        phrases: [
          {
            ...samplePhrase,
            id: 'p-b1',
            english: 'could i switch to oat milk?',
            japanese: '旧バックアップ更新訳',
            lastReviewedAt: 6000,
            reviewCount: 2,
            masteryLevel: 2,
          },
          {
            ...samplePhrase,
            id: 'p-b1-new',
            english: 'Check, please.',
            japanese: 'お会計お願いします。',
            createdAt: 2500,
          },
        ],
        sessions: [sampleSession],
        preferences: {
          speechRate: 0.85,
          showSubtitles: false,
        },
      })
    );
    const middleBackup = parseBackupJson(
      JSON.stringify({
        schema: 'koetalk-backup',
        version: 1,
        appVersion: '0.13.0',
        exportedAt: '2026-12-10T00:00:00.000Z',
        phrases: [
          {
            ...samplePhrase,
            id: 'p-b2-dup',
            english: 'Check, please.',
            japanese: 'お会計お願いします。',
            createdAt: 2500,
            lastReviewedAt: 7000,
            reviewCount: 2,
          },
        ],
        sessions: [{ ...sampleSession, id: 's-2', startedAt: 6000 }],
        customScenarios: [customScenarioA],
        preferences: {
          speechRate: 1.0,
          dailyGoalMinutes: 10,
          openaiApiKey: 'sk-SHOULD_NOT_APPEAR',
        },
      })
    );
    const newestBackup = parseBackupJson(
      JSON.stringify({
        schema: 'lingopace-backup',
        version: 1,
        appVersion: '0.16.0',
        exportedAt: '2026-12-20T00:00:00.000Z',
        phrases: [
          {
            ...samplePhrase,
            id: 'p-b3-existing',
            english: 'Could I switch to oat milk?',
            japanese: '最新訳',
            lastReviewedAt: 10000,
            reviewCount: 4,
            masteryLevel: 3,
          },
          {
            ...samplePhrase,
            id: 'p-b3-new',
            english: 'Excuse me.',
            japanese: 'すみません。',
            createdAt: 9000,
          },
        ],
        sessions: [
          { ...sampleSession, id: 's-2', startedAt: 6000 },
          { ...sampleSession, id: 's-3', startedAt: 12000 },
        ],
        customScenarios: [customScenarioA, customScenarioB],
        preferences: {
          ttsEngine: 'ai',
        },
      })
    );

    expect(oldBackup.ok && middleBackup.ok && newestBackup.ok).toBe(true);
    if (!oldBackup.ok || !middleBackup.ok || !newestBackup.ok) return;
    expect(oldBackup.data.schema).toBe('lingopace-backup');
    expect(newestBackup.data.schema).toBe('lingopace-backup');

    // Pass backups out of chronological order to verify sorting oldest -> newest.
    const batch = mergeBackupBatch(
      {
        phrases: [currentPhrase],
        sessions: [sampleSession],
        customScenarios: [],
      },
      [
        { data: newestBackup.data, explicitPreferences: newestBackup.explicitPreferences },
        { data: oldBackup.data, explicitPreferences: oldBackup.explicitPreferences },
        { data: middleBackup.data, explicitPreferences: middleBackup.explicitPreferences },
      ]
    );

    expect(batch.fileCount).toBe(3);
    expect(batch.phrases).toHaveLength(3);
    expect(batch.addedPhrases).toBe(2);
    expect(batch.updatedPhrases).toBe(1);
    expect(batch.sessions).toHaveLength(3);
    expect(batch.addedSessions).toBe(2);
    expect(batch.customScenarios).toHaveLength(2);
    expect(batch.addedCustomScenarios).toBe(2);

    const oatMilk = batch.phrases.find((p) => p.english.toLowerCase().includes('oat milk'));
    expect(oatMilk?.japanese).toBe('最新訳');
    expect(oatMilk?.reviewCount).toBe(4);
    expect(oatMilk?.masteryLevel).toBe(3);

    const checkPlease = batch.phrases.find((p) => p.english === 'Check, please.');
    expect(checkPlease?.reviewCount).toBe(2);

    expect(batch.mergedPreferencesPatch).toEqual({
      speechRate: 1.0,
      showSubtitles: false,
      dailyGoalMinutes: 10,
      ttsEngine: 'ai',
    });
    expect('aiProvider' in batch.mergedPreferencesPatch).toBe(false);
    expect('reminderTime' in batch.mergedPreferencesPatch).toBe(false);
    expect('openaiApiKey' in batch.mergedPreferencesPatch).toBe(false);
  });

  it('preserves reviewKind and promptEn across backup serialize, parse, and merge', () => {
    const reactionPhrase: PhraseItem = {
      ...samplePhrase,
      id: 'p-qr-1',
      scenarioId: 'quick-reaction',
      scenarioTitleJa: '英語3秒リアクション',
      english: 'To go, please.',
      japanese: '店内でお召し上がりですか、お持ち帰りですか？',
      reviewKind: 'reaction',
      promptEn: 'Would you like that for here or to go?',
    };
    const legacyPhrase: PhraseItem = {
      ...reactionPhrase,
      id: 'p-qr-legacy',
      reviewKind: undefined,
      promptEn: undefined,
      lastReviewedAt: null,
      reviewCount: 0,
    };

    const json = serializeBackup({
      phrases: [reactionPhrase],
      sessions: [],
      settings: DEFAULT_SETTINGS,
    });
    const parsed = parseBackupJson(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.data.phrases[0].reviewKind).toBe('reaction');
    expect(parsed.data.phrases[0].promptEn).toBe('Would you like that for here or to go?');

    const merged = mergeRestoredPhrases([legacyPhrase], parsed.data.phrases);
    expect(merged.merged[0].reviewKind).toBe('reaction');
    expect(merged.merged[0].promptEn).toBe('Would you like that for here or to go?');
  });

  it('matches polished phrases by ID without resurrecting old wording and merges review state independently', () => {
    const oldReviewed: PhraseItem = {
      ...samplePhrase,
      id: 'p-polish-1',
      english: 'I want coffee please.',
      japanese: 'コーヒーが欲しい。',
      nuanceNote: '古いメモ',
      createdAt: 1000,
      lastReviewedAt: 9000,
      nextReviewAt: 20000,
      reviewCount: 5,
      masteryLevel: 2,
      fsrs: {
        stability: 10,
        difficulty: 4,
        elapsedDays: 2,
        scheduledDays: 7,
        reps: 5,
        lapses: 0,
        state: 'review',
      },
    };
    const polishedNewerContent: PhraseItem = {
      ...samplePhrase,
      id: 'p-polish-1',
      english: 'Could I get a coffee, please?',
      japanese: 'コーヒーを1杯いただけますか？',
      nuanceNote: '丁寧で自然な注文表現です。',
      createdAt: 1200,
      lastReviewedAt: 2000,
      nextReviewAt: 5000,
      reviewCount: 1,
      masteryLevel: 1,
      contentUpdatedAt: 12000,
      polishedAt: 12000,
      polishedByModel: 'gemini:pro',
      createdByModel: 'gemini:flash-lite',
    };

    const result = mergeRestoredPhrases([oldReviewed], [polishedNewerContent]);
    expect(result.addedCount).toBe(0);
    expect(result.updatedCount).toBe(1);
    expect(result.merged).toHaveLength(1);
    expect(result.merged[0].english).toBe('Could I get a coffee, please?');
    expect(result.merged[0].japanese).toBe('コーヒーを1杯いただけますか？');
    expect(result.merged[0].contentUpdatedAt).toBe(12000);
    expect(result.merged[0].polishedByModel).toBe('gemini:pro');
    expect(result.merged[0].createdByModel).toBe('gemini:flash-lite');
    expect(result.merged[0].createdAt).toBe(1000);
    expect(result.merged[0].lastReviewedAt).toBe(9000);
    expect(result.merged[0].reviewCount).toBe(5);
    expect(result.merged[0].masteryLevel).toBe(2);
    expect(result.merged[0].fsrs?.stability).toBe(10);

    // Reverse direction: older unpolished backup must NOT overwrite polished phrase
    const reverse = mergeRestoredPhrases([polishedNewerContent], [oldReviewed]);
    expect(reverse.merged).toHaveLength(1);
    expect(reverse.merged[0].english).toBe('Could I get a coffee, please?');
    expect(reverse.merged[0].reviewCount).toBe(5);
    expect(reverse.merged[0].polishedByModel).toBe('gemini:pro');

    const batch = mergeBackupBatch(
      { phrases: [oldReviewed], sessions: [], customScenarios: [] },
      [
        {
          data: {
            schema: 'lingopace-backup',
            version: 1,
            exportedAt: '2026-12-29T12:00:00.000Z',
            phrases: [polishedNewerContent],
            sessions: [],
            preferences: DEFAULT_SETTINGS,
          },
        },
      ]
    );
    expect(batch.addedPhrases).toBe(0);
    expect(batch.updatedPhrases).toBe(1);
    expect(batch.phrases[0].english).toBe('Could I get a coffee, please?');
  });

  it('updates custom scenarios on backup and Drive sync when contentUpdatedAt is newer', () => {
    const oldScenario: Scenario = {
      id: 'custom-sync-1',
      titleJa: '納期相談',
      titleEn: 'Deadline Chat',
      category: 'business',
      level: 'intermediate',
      estimatedMinutes: 4,
      descriptionJa: 'テスト用シーン',
      aiRole: 'Manager',
      aiPersonaPrompt: 'Be kind.',
      openingMessageEn: 'How is it going?',
      openingMessageJa: 'どうですか？',
      initialHints: [{ english: 'Wait two days.', japanese: '2日待って。' }],
      warmupPhrases: [],
      isCustom: true,
      createdAt: 1000,
      createdByModel: 'gemini:flash-lite',
    };
    const updatedScenario: Scenario = {
      ...oldScenario,
      initialHints: [
        { english: 'Could we push it back by two days?', japanese: '2日後ろ倒しできますか？' },
      ],
      contentUpdatedAt: 9000,
      polishedAt: 9000,
      polishedByModel: 'gemini:pro',
    };

    const merged = mergeRestoredCustomScenarios([oldScenario], [updatedScenario]);
    expect(merged.addedCount).toBe(0);
    expect(merged.updatedCount).toBe(1);
    expect(merged.merged[0].initialHints[0].english).toBe('Could we push it back by two days?');
    expect(merged.merged[0].polishedByModel).toBe('gemini:pro');
    expect(merged.merged[0].createdByModel).toBe('gemini:flash-lite');

    const localPayload = JSON.parse(
      serializeBackup({
        phrases: [],
        sessions: [],
        customScenarios: [oldScenario],
        settings: DEFAULT_SETTINGS,
      })
    );
    const remotePayload = JSON.parse(
      serializeBackup({
        phrases: [],
        sessions: [],
        customScenarios: [updatedScenario],
        settings: DEFAULT_SETTINGS,
      })
    );
    const syncRes = mergeSyncPayloads(localPayload, remotePayload);
    expect(syncRes.merged.customScenarios?.[0].initialHints[0].english).toBe(
      'Could we push it back by two days?'
    );
  });

  it('round-trips optional tombstones and restoredAt and applies deletions in mergeBackupBatch', () => {
    const now = Date.now();
    const deletedTs = now - 1000;
    let tombstones = createEmptyTombstones();
    tombstones = recordPhraseDeletion(
      tombstones,
      { id: samplePhrase.id, english: samplePhrase.english },
      deletedTs
    );
    tombstones = recordSessionDeletion(tombstones, sampleSession.id, deletedTs);

    const json = serializeBackup(
      {
        phrases: [],
        sessions: [],
        tombstones,
        settings: DEFAULT_SETTINGS,
      },
      new Date(now)
    );
    const parsed = parseBackupJson(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.data.tombstones?.phrases).toHaveLength(1);
    expect(parsed.data.tombstones?.sessions).toHaveLength(1);

    const batch = mergeBackupBatch(
      {
        phrases: [{ ...samplePhrase, createdAt: 1000, lastReviewedAt: 2000 }],
        sessions: [{ ...sampleSession, startedAt: 1000, endedAt: 2000 }],
        customScenarios: [],
      },
      [{ data: parsed.data }],
      now
    );

    expect(batch.deletedPhrases).toBe(1);
    expect(batch.deletedSessions).toBe(1);
    expect(batch.phrases).toHaveLength(0);
    expect(batch.sessions).toHaveLength(0);
    expect(batch.tombstones.phrases).toHaveLength(1);

    // Restored phrase with restoredAt > deletedAt round-trips and survives
    const restoredJson = serializeBackup(
      {
        phrases: [{ ...samplePhrase, restoredAt: now + 5000 }],
        sessions: [],
        settings: DEFAULT_SETTINGS,
      },
      new Date(now + 5000)
    );
    const restoredParsed = parseBackupJson(restoredJson);
    expect(restoredParsed.ok).toBe(true);
    if (!restoredParsed.ok) return;
    expect(restoredParsed.data.phrases[0].restoredAt).toBe(now + 5000);
  });
});
