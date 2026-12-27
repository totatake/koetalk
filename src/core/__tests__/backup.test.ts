import { describe, expect, it } from 'vitest';
import {
  mergeRestoredPhrases,
  mergeRestoredSessions,
  parseBackupJson,
  serializeBackup,
} from '../backup/backup';
import { DEFAULT_SETTINGS, type PhraseItem, type SessionRecord } from '../types';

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

    for (const [key, val] of Object.entries(secrets)) {
      expect(json).not.toContain(val);
      expect(json).not.toContain(key);
    }

    const parsed = parseBackupJson(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.data.schema).toBe('koetalk-backup');
    expect(parsed.data.version).toBe(1);
    expect(parsed.data.phrases).toHaveLength(1);
    expect(parsed.data.sessions).toHaveLength(1);
    expect(parsed.data.preferences.speechRate).toBe(0.9);
    expect(parsed.data.preferences.showSubtitles).toBe(false);
    expect('geminiApiKey' in parsed.data.preferences).toBe(false);
    expect('openaiApiKey' in parsed.data.preferences).toBe(false);
    expect('customApiKey' in parsed.data.preferences).toBe(false);
    expect('claudeApiKey' in parsed.data.preferences).toBe(false);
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
});
