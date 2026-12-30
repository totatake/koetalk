import type {
  DeletedEntityTombstone,
  DeletedPhraseTombstone,
  DeletionTombstones,
  PhraseItem,
  Scenario,
  SessionRecord,
} from '../types';

export const TOMBSTONE_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000; // 180 days
export const TOMBSTONE_MAX_ITEMS_PER_KIND = 500;

export function normalizeEnglishKey(english: string): string {
  return english.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function createEmptyTombstones(): DeletionTombstones {
  return {
    phrases: [],
    sessions: [],
    customScenarios: [],
  };
}

export function hasAnyTombstones(tombstones: DeletionTombstones | undefined): boolean {
  if (!tombstones) return false;
  return (
    tombstones.phrases.length > 0 ||
    tombstones.sessions.length > 0 ||
    tombstones.customScenarios.length > 0
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePhraseTombstoneList(raw: unknown): DeletedPhraseTombstone[] {
  if (!Array.isArray(raw)) return [];
  const results: DeletedPhraseTombstone[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const deletedAt =
      typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt) && item.deletedAt > 0
        ? item.deletedAt
        : 0;
    if (!id || deletedAt <= 0) continue;
    const englishKey =
      typeof item.englishKey === 'string' ? normalizeEnglishKey(item.englishKey) : '';
    results.push({ id, englishKey, deletedAt });
  }
  return results;
}

function normalizeEntityTombstoneList(raw: unknown): DeletedEntityTombstone[] {
  if (!Array.isArray(raw)) return [];
  const results: DeletedEntityTombstone[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const deletedAt =
      typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt) && item.deletedAt > 0
        ? item.deletedAt
        : 0;
    if (!id || deletedAt <= 0) continue;
    results.push({ id, deletedAt });
  }
  return results;
}

export function normalizeTombstones(raw: unknown): DeletionTombstones {
  if (!isRecord(raw)) return createEmptyTombstones();
  return {
    phrases: normalizePhraseTombstoneList(raw.phrases),
    sessions: normalizeEntityTombstoneList(raw.sessions),
    customScenarios: normalizeEntityTombstoneList(raw.customScenarios),
  };
}

function prunePhraseList(
  list: DeletedPhraseTombstone[],
  cutoff: number
): DeletedPhraseTombstone[] {
  const byId = new Map<string, DeletedPhraseTombstone>();
  for (const item of list) {
    if (cutoff > 0 && item.deletedAt < cutoff) continue;
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
      continue;
    }
    byId.set(item.id, {
      id: item.id,
      englishKey: item.englishKey || existing.englishKey,
      deletedAt: Math.max(existing.deletedAt, item.deletedAt),
    });
  }
  return Array.from(byId.values())
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, TOMBSTONE_MAX_ITEMS_PER_KIND);
}

function pruneEntityList(
  list: DeletedEntityTombstone[],
  cutoff: number
): DeletedEntityTombstone[] {
  const byId = new Map<string, DeletedEntityTombstone>();
  for (const item of list) {
    if (cutoff > 0 && item.deletedAt < cutoff) continue;
    const existing = byId.get(item.id);
    if (!existing || item.deletedAt > existing.deletedAt) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, TOMBSTONE_MAX_ITEMS_PER_KIND);
}

export function pruneTombstones(
  tombstones: DeletionTombstones,
  now = Date.now()
): DeletionTombstones {
  const cutoff = now > TOMBSTONE_MAX_AGE_MS ? now - TOMBSTONE_MAX_AGE_MS : 0;
  return {
    phrases: prunePhraseList(tombstones.phrases, cutoff),
    sessions: pruneEntityList(tombstones.sessions, cutoff),
    customScenarios: pruneEntityList(tombstones.customScenarios, cutoff),
  };
}

export function mergeTombstones(
  a: DeletionTombstones | undefined,
  b: DeletionTombstones | undefined,
  now = Date.now()
): DeletionTombstones {
  const left = a ?? createEmptyTombstones();
  const right = b ?? createEmptyTombstones();
  return pruneTombstones(
    {
      phrases: [...left.phrases, ...right.phrases],
      sessions: [...left.sessions, ...right.sessions],
      customScenarios: [...left.customScenarios, ...right.customScenarios],
    },
    now
  );
}

export function recordPhraseDeletion(
  current: DeletionTombstones,
  phrase: { id: string; english?: string },
  now = Date.now()
): DeletionTombstones {
  const id = phrase.id.trim();
  if (!id) return current;
  const englishKey = phrase.english ? normalizeEnglishKey(phrase.english) : '';
  return pruneTombstones(
    {
      ...current,
      phrases: [{ id, englishKey, deletedAt: now }, ...current.phrases],
    },
    now
  );
}

export function recordSessionDeletion(
  current: DeletionTombstones,
  id: string,
  now = Date.now()
): DeletionTombstones {
  const trimmed = id.trim();
  if (!trimmed) return current;
  return pruneTombstones(
    {
      ...current,
      sessions: [{ id: trimmed, deletedAt: now }, ...current.sessions],
    },
    now
  );
}

export function recordCustomScenarioDeletion(
  current: DeletionTombstones,
  id: string,
  now = Date.now()
): DeletionTombstones {
  const trimmed = id.trim();
  if (!trimmed) return current;
  return pruneTombstones(
    {
      ...current,
      customScenarios: [{ id: trimmed, deletedAt: now }, ...current.customScenarios],
    },
    now
  );
}

export function clearPhraseTombstone(
  current: DeletionTombstones,
  phrase: { id: string; english: string }
): DeletionTombstones {
  const englishKey = normalizeEnglishKey(phrase.english);
  const nextPhrases = current.phrases.filter(
    (entry) =>
      entry.id !== phrase.id &&
      (entry.englishKey === '' || entry.englishKey !== englishKey)
  );
  if (nextPhrases.length === current.phrases.length) return current;
  return { ...current, phrases: nextPhrases };
}

export function clearSessionTombstone(
  current: DeletionTombstones,
  id: string
): DeletionTombstones {
  const nextSessions = current.sessions.filter((entry) => entry.id !== id);
  if (nextSessions.length === current.sessions.length) return current;
  return { ...current, sessions: nextSessions };
}

export function clearCustomScenarioTombstone(
  current: DeletionTombstones,
  id: string
): DeletionTombstones {
  const nextScenarios = current.customScenarios.filter((entry) => entry.id !== id);
  if (nextScenarios.length === current.customScenarios.length) return current;
  return { ...current, customScenarios: nextScenarios };
}

export function getPhraseActivityAt(phrase: PhraseItem): number {
  return Math.max(
    phrase.createdAt,
    phrase.lastReviewedAt ?? 0,
    phrase.contentUpdatedAt ?? 0,
    phrase.restoredAt ?? 0
  );
}

export function getSessionActivityAt(session: SessionRecord): number {
  return Math.max(session.endedAt, session.startedAt, session.restoredAt ?? 0);
}

export function getScenarioActivityAt(scenario: Scenario): number {
  return Math.max(
    scenario.createdAt ?? 0,
    scenario.contentUpdatedAt ?? 0,
    scenario.polishedAt ?? 0,
    scenario.restoredAt ?? 0
  );
}

export type ApplyTombstonesResult = {
  phrases: PhraseItem[];
  sessions: SessionRecord[];
  customScenarios: Scenario[];
  tombstones: DeletionTombstones;
  deletedPhrases: number;
  deletedSessions: number;
  deletedCustomScenarios: number;
};

export function applyTombstonesToEntities(params: {
  phrases: PhraseItem[];
  sessions: SessionRecord[];
  customScenarios: Scenario[];
  tombstones: DeletionTombstones;
  now?: number;
}): ApplyTombstonesResult {
  const now = params.now ?? Date.now();
  const pruned = pruneTombstones(params.tombstones, now);

  const supersededPhraseIds = new Set<string>();
  const survivingPhrases: PhraseItem[] = [];
  let deletedPhrases = 0;

  for (const phrase of params.phrases) {
    const englishKey = normalizeEnglishKey(phrase.english);
    const matching = pruned.phrases.filter(
      (t) => t.id === phrase.id || (t.englishKey !== '' && t.englishKey === englishKey)
    );
    if (matching.length === 0) {
      survivingPhrases.push(phrase);
      continue;
    }
    const maxDeletedAt = Math.max(...matching.map((t) => t.deletedAt));
    if (maxDeletedAt >= getPhraseActivityAt(phrase)) {
      deletedPhrases += 1;
    } else {
      survivingPhrases.push(phrase);
      for (const m of matching) {
        supersededPhraseIds.add(m.id);
      }
    }
  }

  const supersededSessionIds = new Set<string>();
  const survivingSessions: SessionRecord[] = [];
  let deletedSessions = 0;

  for (const session of params.sessions) {
    const matching = pruned.sessions.filter((t) => t.id === session.id);
    if (matching.length === 0) {
      survivingSessions.push(session);
      continue;
    }
    const maxDeletedAt = Math.max(...matching.map((t) => t.deletedAt));
    if (maxDeletedAt >= getSessionActivityAt(session)) {
      deletedSessions += 1;
    } else {
      survivingSessions.push(session);
      for (const m of matching) {
        supersededSessionIds.add(m.id);
      }
    }
  }

  const supersededScenarioIds = new Set<string>();
  const survivingScenarios: Scenario[] = [];
  let deletedCustomScenarios = 0;

  for (const scenario of params.customScenarios) {
    const matching = pruned.customScenarios.filter((t) => t.id === scenario.id);
    if (matching.length === 0) {
      survivingScenarios.push(scenario);
      continue;
    }
    const maxDeletedAt = Math.max(...matching.map((t) => t.deletedAt));
    if (maxDeletedAt >= getScenarioActivityAt(scenario)) {
      deletedCustomScenarios += 1;
    } else {
      survivingScenarios.push(scenario);
      for (const m of matching) {
        supersededScenarioIds.add(m.id);
      }
    }
  }

  return {
    phrases: survivingPhrases,
    sessions: survivingSessions,
    customScenarios: survivingScenarios,
    tombstones: pruneTombstones(
      {
        phrases: pruned.phrases.filter((t) => !supersededPhraseIds.has(t.id)),
        sessions: pruned.sessions.filter((t) => !supersededSessionIds.has(t.id)),
        customScenarios: pruned.customScenarios.filter((t) => !supersededScenarioIds.has(t.id)),
      },
      now
    ),
    deletedPhrases,
    deletedSessions,
    deletedCustomScenarios,
  };
}
