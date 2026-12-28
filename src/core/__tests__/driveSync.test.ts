import { describe, expect, it, vi } from 'vitest';
import { createBackupPayload } from '../backup/backup';
import {
  DRIVE_SYNC_FILENAME,
  LEGACY_DRIVE_SYNC_FILENAME,
  findDriveSyncFile,
  getDriveScopeUrl,
  mergeSyncPayloads,
  syncWithGoogleDrive,
} from '../sync/driveSync';
import { DEFAULT_SETTINGS, type PhraseItem, type SessionRecord } from '../types';

const phraseBase: PhraseItem = {
  id: 'p-1',
  english: 'How have you been?',
  japanese: '最近どう？',
  nuanceNote: 'casual greeting',
  scenarioId: 'smalltalk',
  scenarioTitleJa: '雑談',
  source: 'coach',
  createdAt: 1000,
  lastReviewedAt: 2000,
  nextReviewAt: 100000,
  reviewCount: 1,
  masteryLevel: 1,
};

const sessionBase: SessionRecord = {
  id: 's-1',
  scenarioId: 'smalltalk',
  scenarioTitleJa: '雑談',
  category: 'freetalk',
  level: 'beginner',
  startedAt: 1000,
  endedAt: 5000,
  messages: [],
  userTurnCount: 2,
  coachHelpCount: 0,
  savedPhraseCount: 1,
};

describe('Google Drive local-first sync', () => {
  it('uses minimal OAuth scopes', () => {
    expect(getDriveScopeUrl('appdata')).toBe('https://www.googleapis.com/auth/drive.appdata');
    expect(getDriveScopeUrl('file')).toBe('https://www.googleapis.com/auth/drive.file');
  });

  it('merges bidirectional FSRS review history without duplicates', () => {
    const local = createBackupPayload(
      {
        phrases: [phraseBase],
        sessions: [sessionBase],
        settings: DEFAULT_SETTINGS,
      },
      new Date('2026-12-27T01:00:00.000Z')
    );

    const newerRemotePhrase: PhraseItem = {
      ...phraseBase,
      id: 'p-remote-copy',
      lastReviewedAt: 9000,
      reviewCount: 3,
      masteryLevel: 2,
      fsrs: {
        stability: 5.2,
        difficulty: 4.5,
        elapsedDays: 1,
        scheduledDays: 5,
        reps: 3,
        lapses: 0,
        state: 'review',
      },
    };
    const remoteOnlyPhrase: PhraseItem = {
      ...phraseBase,
      id: 'p-2',
      english: 'Sounds great!',
      japanese: 'いいね！',
    };
    const remoteOnlySession: SessionRecord = {
      ...sessionBase,
      id: 's-2',
      startedAt: 9000,
    };

    const remote = createBackupPayload(
      {
        phrases: [newerRemotePhrase, remoteOnlyPhrase],
        sessions: [sessionBase, remoteOnlySession],
        settings: { ...DEFAULT_SETTINGS, speechRate: 1.0 },
      },
      new Date('2026-12-27T02:00:00.000Z')
    );

    const result = mergeSyncPayloads(local, remote, new Date('2026-12-27T03:00:00.000Z'));
    expect(result.addedPhrases).toBe(1);
    expect(result.updatedPhrases).toBe(1);
    expect(result.addedSessions).toBe(1);
    expect(result.merged.phrases).toHaveLength(2);
    expect(result.merged.sessions).toHaveLength(2);

    const mergedGreeting = result.merged.phrases.find((p) => p.english === 'How have you been?');
    expect(mergedGreeting?.reviewCount).toBe(3);
    expect(mergedGreeting?.fsrs?.stability).toBe(5.2);
    expect(result.merged.preferences.speechRate).toBe(1.0);
  });

  it('creates remote file via multipart POST without leaking API keys', async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('uploadType=multipart')) {
        expect(init?.method).toBe('POST');
        expect(String(init?.body)).toContain(DRIVE_SYNC_FILENAME);
        expect(String(init?.body)).not.toContain('AIzaSECRET');
        expect(String(init?.body)).not.toContain('sk-SECRET');
        expect(String(init?.body)).not.toContain('googleDriveClientId');
        return { ok: true, status: 200, json: async () => ({ id: 'drive-file-123' }) };
      }
      if (url.includes('/drive/v3/files?')) {
        return { ok: true, status: 200, json: async () => ({ files: [] }) };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const localPayload = createBackupPayload({
      phrases: [phraseBase],
      sessions: [sessionBase],
      settings: {
        ...DEFAULT_SETTINGS,
        geminiApiKey: 'AIzaSECRET',
        openaiApiKey: 'sk-SECRET',
        googleDriveClientId: '12345.apps.googleusercontent.com',
      },
    });

    const summary = await syncWithGoogleDrive({
      accessToken: 'tok-mem-only',
      scope: 'appdata',
      localPayload,
      fetchImpl: mockFetch,
    });

    expect(summary.createdRemote).toBe(true);
    expect(summary.fileId).toBe('drive-file-123');
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('downloads, merges, and PATCH-updates existing remote file', async () => {
    const remotePayload = createBackupPayload({
      phrases: [{ ...phraseBase, id: 'p-remote', english: 'See you soon.', japanese: 'またね。' }],
      sessions: [],
      settings: DEFAULT_SETTINGS,
    });

    const mockFetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/drive/v3/files?')) {
        return { ok: true, status: 200, json: async () => ({ files: [{ id: 'existing-id' }] }) };
      }
      if (url.includes('alt=media')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(remotePayload) };
      }
      if (url.includes('uploadType=media')) {
        expect(init?.method).toBe('PATCH');
        return { ok: true, status: 200, json: async () => ({ id: 'existing-id' }) };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const summary = await syncWithGoogleDrive({
      accessToken: 'tok-mem-only',
      scope: 'file',
      localPayload: createBackupPayload({
        phrases: [phraseBase],
        sessions: [sessionBase],
        settings: DEFAULT_SETTINGS,
      }),
      fetchImpl: mockFetch,
    });

    expect(summary.createdRemote).toBe(false);
    expect(summary.addedPhrases).toBe(1);
    expect(summary.mergedPayload.phrases).toHaveLength(2);
  });

  it('handles HTTP 401 cleanly', async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    await expect(
      syncWithGoogleDrive({
        accessToken: 'expired',
        scope: 'appdata',
        localPayload: createBackupPayload({
          phrases: [],
          sessions: [],
          settings: DEFAULT_SETTINGS,
        }),
        fetchImpl: mockFetch,
      })
    ).rejects.toThrow(/認証/);
  });

  it('falls back to legacy koetalk-sync.json and prefers lingopace-sync.json when both exist', async () => {
    const legacyOnlyFetch = vi.fn().mockImplementation(async (url: string) => {
      expect(url).toContain(encodeURIComponent(DRIVE_SYNC_FILENAME));
      expect(url).toContain(encodeURIComponent(LEGACY_DRIVE_SYNC_FILENAME));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          files: [{ id: 'legacy-id', name: LEGACY_DRIVE_SYNC_FILENAME }],
        }),
      };
    });
    expect(await findDriveSyncFile('tok', 'appdata', legacyOnlyFetch)).toBe('legacy-id');

    const bothExistFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        files: [
          { id: 'legacy-id', name: LEGACY_DRIVE_SYNC_FILENAME },
          { id: 'new-id', name: DRIVE_SYNC_FILENAME },
        ],
      }),
    });
    expect(await findDriveSyncFile('tok', 'file', bothExistFetch)).toBe('new-id');
  });
});
