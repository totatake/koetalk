import { describe, expect, it } from 'vitest';
import { createBackupPayload, prepareRestoreSnapshot } from '../backup/backup';
import {
  TOMBSTONE_MAX_AGE_MS,
  TOMBSTONE_MAX_ITEMS_PER_KIND,
  applyTombstonesToEntities,
  createEmptyTombstones,
  pruneTombstones,
  recordCustomScenarioDeletion,
  recordPhraseDeletion,
  recordSessionDeletion,
} from '../backup/tombstones';
import { mergeSyncPayloads } from '../sync/driveSync';
import { DEFAULT_SETTINGS, type PhraseItem, type Scenario, type SessionRecord } from '../types';

function makePhrase(overrides: Partial<PhraseItem> & { id: string }): PhraseItem {
  return {
    english: 'Could I have a coffee?',
    japanese: 'コーヒーをいただけますか？',
    nuanceNote: '',
    scenarioId: 'cafe',
    scenarioTitleJa: 'カフェ',
    source: 'coach',
    createdAt: 1000,
    lastReviewedAt: null,
    nextReviewAt: 1000,
    reviewCount: 0,
    masteryLevel: 0,
    ...overrides,
  };
}

function makeSession(overrides: Partial<SessionRecord> & { id: string }): SessionRecord {
  return {
    scenarioId: 'cafe',
    scenarioTitleJa: 'カフェ',
    category: 'daily',
    level: 'beginner',
    startedAt: 1000,
    endedAt: 2000,
    messages: [],
    userTurnCount: 1,
    coachHelpCount: 0,
    savedPhraseCount: 0,
    ...overrides,
  };
}

function makeScenario(overrides: Partial<Scenario> & { id: string }): Scenario {
  return {
    titleJa: 'カスタムシーン',
    titleEn: 'Custom Scenario',
    category: 'daily',
    level: 'beginner',
    estimatedMinutes: 3,
    descriptionJa: 'desc',
    aiRole: 'friend',
    aiPersonaPrompt: 'be friendly',
    openingMessageEn: 'Hi!',
    openingMessageJa: 'やあ！',
    initialHints: [],
    warmupPhrases: [],
    isCustom: true,
    createdAt: 1000,
    ...overrides,
  };
}

describe('Deletion tombstones', () => {
  it('prunes expired tombstones (>180 days) and caps each list at 500 items', () => {
    const now = TOMBSTONE_MAX_AGE_MS + 10_000;
    const oldTs = now - TOMBSTONE_MAX_AGE_MS - 1;
    const validTs = now - 5_000;

    let tombstones = createEmptyTombstones();
    tombstones = recordPhraseDeletion(tombstones, { id: 'old-p', english: 'Old phrase' }, oldTs);
    tombstones = recordSessionDeletion(tombstones, 'old-s', oldTs);
    tombstones = recordCustomScenarioDeletion(tombstones, 'old-sc', oldTs);

    const manyPhrases = Array.from({ length: TOMBSTONE_MAX_ITEMS_PER_KIND + 20 }, (_, i) => ({
      id: `p-${i}`,
      englishKey: `phrase ${i}`,
      deletedAt: validTs + i,
    }));

    const pruned = pruneTombstones(
      {
        phrases: [...tombstones.phrases, ...manyPhrases],
        sessions: tombstones.sessions,
        customScenarios: tombstones.customScenarios,
      },
      now
    );

    expect(pruned.phrases).toHaveLength(TOMBSTONE_MAX_ITEMS_PER_KIND);
    expect(pruned.phrases.some((t) => t.id === 'old-p')).toBe(false);
    expect(pruned.phrases[0].id).toBe(`p-${TOMBSTONE_MAX_ITEMS_PER_KIND + 19}`);
    expect(pruned.sessions).toHaveLength(0);
    expect(pruned.customScenarios).toHaveLength(0);
  });

  it('keeps surviving phrase when duplicate-merge records an ID-only tombstone', () => {
    const survivor = makePhrase({ id: 'p-survivor', english: 'Sounds great!' });
    const dupTombstone = recordPhraseDeletion(createEmptyTombstones(), { id: 'p-dup' }, 5000);

    const res = applyTombstonesToEntities({
      phrases: [survivor],
      sessions: [],
      customScenarios: [],
      tombstones: dupTombstone,
      now: 6000,
    });

    expect(res.deletedPhrases).toBe(0);
    expect(res.phrases).toHaveLength(1);
    expect(res.phrases[0].id).toBe('p-survivor');
    expect(res.tombstones.phrases).toHaveLength(1);
    expect(res.tombstones.phrases[0].englishKey).toBe('');
  });

  it('revives a previously deleted phrase when re-saved later and clears the stale tombstone', () => {
    const tombstones = recordPhraseDeletion(
      createEmptyTombstones(),
      { id: 'p-old', english: 'See you soon!' },
      5000
    );
    const reAdded = makePhrase({
      id: 'p-new',
      english: '  see you soon! ',
      createdAt: 8000,
    });

    const res = applyTombstonesToEntities({
      phrases: [reAdded],
      sessions: [],
      customScenarios: [],
      tombstones,
      now: 9000,
    });

    expect(res.deletedPhrases).toBe(0);
    expect(res.phrases).toHaveLength(1);
    expect(res.phrases[0].id).toBe('p-new');
    expect(res.tombstones.phrases).toHaveLength(0);
  });

  it('stamps restoredAt and clears tombstones in prepareRestoreSnapshot so restored items survive Drive sync', () => {
    const oldPhrase = makePhrase({ id: 'p-1', createdAt: 1000 });
    const oldSession = makeSession({ id: 's-1', startedAt: 1000, endedAt: 2000 });
    const oldScenario = makeScenario({ id: 'sc-1', createdAt: 1000 });

    const snapshotPayload = createBackupPayload({
      phrases: [oldPhrase],
      sessions: [oldSession],
      customScenarios: [oldScenario],
      tombstones: recordPhraseDeletion(createEmptyTombstones(), { id: 'p-1', english: oldPhrase.english }, 3000),
      settings: DEFAULT_SETTINGS,
    });

    const restoreNow = 10_000;
    const restored = prepareRestoreSnapshot(snapshotPayload, restoreNow);
    expect(restored.tombstones).toEqual(createEmptyTombstones());
    expect(restored.phrases[0].restoredAt).toBe(restoreNow);
    expect(restored.sessions[0].restoredAt).toBe(restoreNow);
    expect(restored.customScenarios[0].restoredAt).toBe(restoreNow);

    // Remote Drive still holds older deletion tombstones (ts=5000 < restoreNow=10000)
    let remoteTombstones = createEmptyTombstones();
    remoteTombstones = recordPhraseDeletion(remoteTombstones, { id: 'p-1', english: oldPhrase.english }, 5000);
    remoteTombstones = recordSessionDeletion(remoteTombstones, 's-1', 5000);
    remoteTombstones = recordCustomScenarioDeletion(remoteTombstones, 'sc-1', 5000);

    const localAfterRestore = createBackupPayload({
      ...restored,
      settings: DEFAULT_SETTINGS,
    });
    const remote = createBackupPayload({
      phrases: [],
      sessions: [],
      customScenarios: [],
      tombstones: remoteTombstones,
      settings: DEFAULT_SETTINGS,
    });

    const syncRes = mergeSyncPayloads(localAfterRestore, remote, new Date(12_000));
    expect(syncRes.deletedPhrases).toBe(0);
    expect(syncRes.deletedSessions).toBe(0);
    expect(syncRes.deletedCustomScenarios).toBe(0);
    expect(syncRes.merged.phrases).toHaveLength(1);
    expect(syncRes.merged.sessions).toHaveLength(1);
    expect(syncRes.merged.customScenarios).toHaveLength(1);
    expect(syncRes.merged.tombstones).toBeUndefined();
  });
});
