import {
  CURRENT_BACKUP_SCHEMA,
  mergeRestoredCustomScenarios,
  mergeRestoredPhrases,
  mergeRestoredSessions,
  parseBackupJson,
  type LingoPaceBackupV1,
} from '../backup/backup';
import {
  applyTombstonesToEntities,
  hasAnyTombstones,
  mergeTombstones,
  normalizeEnglishKey,
} from '../backup/tombstones';
import type { DriveSyncScope } from '../types';

export const DRIVE_SYNC_FILENAME = 'lingopace-sync.json';
export const LEGACY_DRIVE_SYNC_FILENAME = 'koetalk-sync.json';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function getDriveScopeUrl(scope: DriveSyncScope): string {
  return scope === 'file'
    ? 'https://www.googleapis.com/auth/drive.file'
    : 'https://www.googleapis.com/auth/drive.appdata';
}

export type MergeSyncResult = {
  merged: LingoPaceBackupV1;
  addedPhrases: number;
  updatedPhrases: number;
  addedSessions: number;
  deletedPhrases: number;
  deletedSessions: number;
  deletedCustomScenarios: number;
};

export function mergeSyncPayloads(
  local: LingoPaceBackupV1,
  remote: LingoPaceBackupV1,
  now = new Date()
): MergeSyncResult {
  const nowMs = now.getTime();
  const phraseMerge = mergeRestoredPhrases(local.phrases, remote.phrases);
  const sessionMerge = mergeRestoredSessions(local.sessions, remote.sessions);
  const customScenarioMerge = mergeRestoredCustomScenarios(
    local.customScenarios ?? [],
    remote.customScenarios ?? []
  );

  const combinedTombstones = mergeTombstones(local.tombstones, remote.tombstones, nowMs);
  const applied = applyTombstonesToEntities({
    phrases: phraseMerge.merged,
    sessions: sessionMerge.merged,
    customScenarios: customScenarioMerge.merged,
    tombstones: combinedTombstones,
    now: nowMs,
  });

  const localPhraseIds = new Set(local.phrases.map((p) => p.id));
  const localPhraseKeys = new Set(local.phrases.map((p) => normalizeEnglishKey(p.english)));
  const localSessionIds = new Set(local.sessions.map((s) => s.id));

  const survivingAddedPhrases = applied.phrases.filter(
    (p) => !localPhraseIds.has(p.id) && !localPhraseKeys.has(normalizeEnglishKey(p.english))
  ).length;
  const survivingAddedSessions = applied.sessions.filter(
    (s) => !localSessionIds.has(s.id)
  ).length;

  const localTs = Date.parse(local.exportedAt) || 0;
  const remoteTs = Date.parse(remote.exportedAt) || 0;
  const newerPreferences = remoteTs > localTs ? remote.preferences : local.preferences;

  return {
    merged: {
      schema: CURRENT_BACKUP_SCHEMA,
      version: 1,
      exportedAt: now.toISOString(),
      phrases: applied.phrases,
      sessions: applied.sessions,
      customScenarios: applied.customScenarios,
      ...(hasAnyTombstones(applied.tombstones) ? { tombstones: applied.tombstones } : {}),
      preferences: newerPreferences,
    },
    addedPhrases: survivingAddedPhrases,
    updatedPhrases: phraseMerge.updatedCount,
    addedSessions: survivingAddedSessions,
    deletedPhrases: applied.deletedPhrases,
    deletedSessions: applied.deletedSessions,
    deletedCustomScenarios: applied.deletedCustomScenarios,
  };
}

function buildAuthError(status: number): Error {
  if (status === 401 || status === 403) {
    return new Error(
      'Google Driveの認証が拒否されたか有効期限が切れました。もう一度同期ボタンから許可してください。'
    );
  }
  return new Error(`Google Drive APIエラー（ステータス ${status}）。`);
}

export async function findDriveSyncFile(
  accessToken: string,
  scope: DriveSyncScope,
  fetchImpl: FetchLike = (url, init) => fetch(url, init)
): Promise<string | null> {
  const spaces = scope === 'appdata' ? 'appDataFolder' : 'drive';
  const query = `(name='${DRIVE_SYNC_FILENAME}' or name='${LEGACY_DRIVE_SYNC_FILENAME}') and trashed=false`;
  const params = new URLSearchParams({
    spaces,
    q: query,
    fields: 'files(id,name,modifiedTime)',
    pageSize: '5',
  });

  const res = await fetchImpl(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    throw buildAuthError(res.status);
  }

  const payload = (await res.json()) as { files?: Array<{ id?: string; name?: string }> };
  const files = payload.files ?? [];
  const preferred = files.find((f) => f.name === DRIVE_SYNC_FILENAME);
  return preferred?.id ?? files[0]?.id ?? null;
}

export async function downloadDriveSyncFile(
  accessToken: string,
  fileId: string,
  fetchImpl: FetchLike = (url, init) => fetch(url, init)
): Promise<LingoPaceBackupV1> {
  const res = await fetchImpl(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    throw buildAuthError(res.status);
  }

  const text = await res.text();
  const parsed = parseBackupJson(text);
  if (!parsed.ok) {
    throw new Error(`Google Drive上の同期ファイルが壊れています: ${parsed.error}`);
  }
  return parsed.data;
}

export async function uploadDriveSyncFile(
  accessToken: string,
  jsonBody: string,
  existingFileId: string | null,
  scope: DriveSyncScope,
  fetchImpl: FetchLike = (url, init) => fetch(url, init)
): Promise<string> {
  if (existingFileId) {
    const res = await fetchImpl(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: jsonBody,
      }
    );
    if (!res.ok) {
      throw buildAuthError(res.status);
    }
    return existingFileId;
  }

  const boundary = 'lingopace_drive_boundary_v1';
  const metadata: Record<string, unknown> = {
    name: DRIVE_SYNC_FILENAME,
    mimeType: 'application/json',
  };
  if (scope === 'appdata') {
    metadata.parents = ['appDataFolder'];
  }

  const multipartBody =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${jsonBody}\r\n` +
    `--${boundary}--`;

  const res = await fetchImpl(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!res.ok) {
    throw buildAuthError(res.status);
  }

  const created = (await res.json()) as { id?: string };
  if (!created.id) {
    throw new Error('Google Driveへのファイル作成IDを取得できませんでした。');
  }
  return created.id;
}

export type DriveSyncSummary = {
  mergedPayload: LingoPaceBackupV1;
  fileId: string;
  syncedAt: string;
  addedPhrases: number;
  updatedPhrases: number;
  addedSessions: number;
  deletedPhrases: number;
  deletedSessions: number;
  deletedCustomScenarios: number;
  createdRemote: boolean;
};

export async function syncWithGoogleDrive(options: {
  accessToken: string;
  scope: DriveSyncScope;
  localPayload: LingoPaceBackupV1;
  fetchImpl?: FetchLike;
  now?: Date;
}): Promise<DriveSyncSummary> {
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const now = options.now ?? new Date();
  const existingFileId = await findDriveSyncFile(options.accessToken, options.scope, fetchImpl);

  let mergedResult: MergeSyncResult;
  let createdRemote = false;

  if (existingFileId) {
    const remotePayload = await downloadDriveSyncFile(options.accessToken, existingFileId, fetchImpl);
    mergedResult = mergeSyncPayloads(options.localPayload, remotePayload, now);
  } else {
    createdRemote = true;
    mergedResult = {
      merged: {
        ...options.localPayload,
        exportedAt: now.toISOString(),
      },
      addedPhrases: 0,
      updatedPhrases: 0,
      addedSessions: 0,
      deletedPhrases: 0,
      deletedSessions: 0,
      deletedCustomScenarios: 0,
    };
  }

  const jsonBody = JSON.stringify(mergedResult.merged);
  const fileId = await uploadDriveSyncFile(
    options.accessToken,
    jsonBody,
    existingFileId,
    options.scope,
    fetchImpl
  );

  return {
    mergedPayload: mergedResult.merged,
    fileId,
    syncedAt: now.toISOString(),
    addedPhrases: mergedResult.addedPhrases,
    updatedPhrases: mergedResult.updatedPhrases,
    addedSessions: mergedResult.addedSessions,
    deletedPhrases: mergedResult.deletedPhrases,
    deletedSessions: mergedResult.deletedSessions,
    deletedCustomScenarios: mergedResult.deletedCustomScenarios,
    createdRemote,
  };
}

export async function overwriteGoogleDriveWithLocal(options: {
  accessToken: string;
  scope: DriveSyncScope;
  localPayload: LingoPaceBackupV1;
  fetchImpl?: FetchLike;
  now?: Date;
}): Promise<{ fileId: string; syncedAt: string; createdRemote: boolean }> {
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const now = options.now ?? new Date();
  const existingFileId = await findDriveSyncFile(options.accessToken, options.scope, fetchImpl);
  const payloadToUpload: LingoPaceBackupV1 = {
    ...options.localPayload,
    exportedAt: now.toISOString(),
  };
  const fileId = await uploadDriveSyncFile(
    options.accessToken,
    JSON.stringify(payloadToUpload),
    existingFileId,
    options.scope,
    fetchImpl
  );

  return {
    fileId,
    syncedAt: now.toISOString(),
    createdRemote: !existingFileId,
  };
}
