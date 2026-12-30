import type {
  AppSettings,
  DeletionTombstones,
  PhraseItem,
  Scenario,
  SessionRecord,
} from '../../core/types';
import type { Storage } from '../../ports/Storage';

// Keep legacy key names intact so existing local data on the same origin migrates seamlessly after renaming to LingoPace.
const DB_NAME = 'koetalk_db';
const DB_VERSION = 2;
const STORE_PHRASES = 'phrases';
const STORE_SESSIONS = 'sessions';
const STORE_CUSTOM_SCENARIOS = 'custom_scenarios';
const STORE_SETTINGS = 'settings';
const SETTINGS_KEY = 'app_settings';
const TOMBSTONES_KEY = 'deletion_tombstones';

const LS_PHRASES_KEY = 'koetalk_fallback_phrases_v1';
const LS_SESSIONS_KEY = 'koetalk_fallback_sessions_v1';
const LS_CUSTOM_SCENARIOS_KEY = 'koetalk_fallback_custom_scenarios_v1';
const LS_SETTINGS_KEY = 'koetalk_fallback_settings_v1';
const LS_TOMBSTONES_KEY = 'koetalk_fallback_tombstones_v1';

class LocalFallbackStorage {
  read<T>(key: string, fallback: T): T {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  write<T>(key: string, value: T): void {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota / private browsing restrictions.
    }
  }
}

export class IndexedDbStorage implements Storage {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly fallback = new LocalFallbackStorage();
  private useFallback = false;

  private openDb(): Promise<IDBDatabase> {
    if (this.useFallback) {
      return Promise.reject(new Error('IndexedDB unavailable'));
    }
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      this.useFallback = true;
      return Promise.reject(new Error('IndexedDB unavailable'));
    }
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const request = window.indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_PHRASES)) {
            db.createObjectStore(STORE_PHRASES, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
            db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_CUSTOM_SCENARIOS)) {
            db.createObjectStore(STORE_CUSTOM_SCENARIOS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
            db.createObjectStore(STORE_SETTINGS);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          this.useFallback = true;
          reject(request.error ?? new Error('IndexedDB open failed'));
        };
      } catch (err) {
        this.useFallback = true;
        reject(err);
      }
    });

    return this.dbPromise;
  }

  async savePhrase(phrase: PhraseItem): Promise<void> {
    await this.putItem(STORE_PHRASES, phrase, undefined, () => {
      const items = this.fallback.read<PhraseItem[]>(LS_PHRASES_KEY, []);
      const filtered = items.filter((i) => i.id !== phrase.id);
      this.fallback.write(LS_PHRASES_KEY, [phrase, ...filtered]);
    });
  }

  async updatePhrase(phrase: PhraseItem): Promise<void> {
    await this.savePhrase(phrase);
  }

  async loadPhrases(): Promise<PhraseItem[]> {
    const items = await this.getAllItems<PhraseItem>(STORE_PHRASES, () =>
      this.fallback.read<PhraseItem[]>(LS_PHRASES_KEY, [])
    );
    return items.sort((a, b) => b.createdAt - a.createdAt);
  }

  async deletePhrase(id: string): Promise<void> {
    await this.deleteItem(STORE_PHRASES, id, () => {
      const items = this.fallback.read<PhraseItem[]>(LS_PHRASES_KEY, []);
      this.fallback.write(
        LS_PHRASES_KEY,
        items.filter((i) => i.id !== id)
      );
    });
  }

  async saveSession(session: SessionRecord): Promise<void> {
    await this.putItem(STORE_SESSIONS, session, undefined, () => {
      const items = this.fallback.read<SessionRecord[]>(LS_SESSIONS_KEY, []);
      const filtered = items.filter((i) => i.id !== session.id);
      this.fallback.write(LS_SESSIONS_KEY, [session, ...filtered]);
    });
  }

  async loadSessions(): Promise<SessionRecord[]> {
    const items = await this.getAllItems<SessionRecord>(STORE_SESSIONS, () =>
      this.fallback.read<SessionRecord[]>(LS_SESSIONS_KEY, [])
    );
    return items.sort((a, b) => b.startedAt - a.startedAt);
  }

  async deleteSession(id: string): Promise<void> {
    await this.deleteItem(STORE_SESSIONS, id, () => {
      const items = this.fallback.read<SessionRecord[]>(LS_SESSIONS_KEY, []);
      this.fallback.write(
        LS_SESSIONS_KEY,
        items.filter((i) => i.id !== id)
      );
    });
  }

  async saveCustomScenario(scenario: Scenario): Promise<void> {
    await this.putItem(STORE_CUSTOM_SCENARIOS, scenario, undefined, () => {
      const items = this.fallback.read<Scenario[]>(LS_CUSTOM_SCENARIOS_KEY, []);
      const filtered = items.filter((i) => i.id !== scenario.id);
      this.fallback.write(LS_CUSTOM_SCENARIOS_KEY, [scenario, ...filtered]);
    });
  }

  async loadCustomScenarios(): Promise<Scenario[]> {
    const items = await this.getAllItems<Scenario>(STORE_CUSTOM_SCENARIOS, () =>
      this.fallback.read<Scenario[]>(LS_CUSTOM_SCENARIOS_KEY, [])
    );
    return items.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }

  async deleteCustomScenario(id: string): Promise<void> {
    await this.deleteItem(STORE_CUSTOM_SCENARIOS, id, () => {
      const items = this.fallback.read<Scenario[]>(LS_CUSTOM_SCENARIOS_KEY, []);
      this.fallback.write(
        LS_CUSTOM_SCENARIOS_KEY,
        items.filter((i) => i.id !== id)
      );
    });
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    await this.putItem(STORE_SETTINGS, settings, SETTINGS_KEY, () => {
      this.fallback.write(LS_SETTINGS_KEY, settings);
    });
  }

  async loadSettings(): Promise<AppSettings | null> {
    try {
      const db = await this.openDb();
      return await new Promise<AppSettings | null>((resolve, reject) => {
        const tx = db.transaction(STORE_SETTINGS, 'readonly');
        const store = tx.objectStore(STORE_SETTINGS);
        const req = store.get(SETTINGS_KEY);
        req.onsuccess = () => resolve((req.result as AppSettings | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return this.fallback.read<AppSettings | null>(LS_SETTINGS_KEY, null);
    }
  }

  async saveTombstones(tombstones: DeletionTombstones): Promise<void> {
    await this.putItem(STORE_SETTINGS, tombstones, TOMBSTONES_KEY, () => {
      this.fallback.write(LS_TOMBSTONES_KEY, tombstones);
    });
  }

  async loadTombstones(): Promise<DeletionTombstones | null> {
    try {
      const db = await this.openDb();
      return await new Promise<DeletionTombstones | null>((resolve, reject) => {
        const tx = db.transaction(STORE_SETTINGS, 'readonly');
        const store = tx.objectStore(STORE_SETTINGS);
        const req = store.get(TOMBSTONES_KEY);
        req.onsuccess = () => resolve((req.result as DeletionTombstones | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return this.fallback.read<DeletionTombstones | null>(LS_TOMBSTONES_KEY, null);
    }
  }

  private async putItem<T>(
    storeName: string,
    value: T,
    key: IDBValidKey | undefined,
    fallbackFn: () => void
  ): Promise<void> {
    try {
      const db = await this.openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        if (key !== undefined) {
          store.put(value, key);
        } else {
          store.put(value);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      fallbackFn();
    }
  }

  private async getAllItems<T>(storeName: string, fallbackFn: () => T[]): Promise<T[]> {
    try {
      const db = await this.openDb();
      return await new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as T[]) ?? []);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return fallbackFn();
    }
  }

  private async deleteItem(
    storeName: string,
    key: IDBValidKey,
    fallbackFn: () => void
  ): Promise<void> {
    try {
      const db = await this.openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        store.delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      fallbackFn();
    }
  }
}
