import type { AiurEvent } from "./types";

export type StoredEvent = {
  key: string; // eventId (namespaced)
  event: AiurEvent;
  attempts: number;
  firstSeenAt: string;
  lastAttemptAt?: string;
  nextAttemptAt?: string;
  lastError?: string;
};

export type PersistAdapter = {
  isAvailable(): boolean;
  count(prefix?: string): Promise<number>;
  put(e: StoredEvent): Promise<void>;
  delete(key: string): Promise<void>;
  getDue(
    limit: number,
    nowIso: string,
    prefix?: string
  ): Promise<StoredEvent[]>;
  update(e: StoredEvent): Promise<void>;
  deleteOlderThan(cutoffIso: string): Promise<number>;
};

const DB_NAME = "aiur_sdk";
const DB_VERSION = 1;
const STORE = "events";

export function createBrowserPersistAdapter(): PersistAdapter {
  return {
    isAvailable() {
      return typeof indexedDB !== "undefined";
    },
    async count(prefix) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const store = tx.objectStore(STORE);
        tx.oncomplete = () => {
          try {
            db.close();
          } catch {}
        };
        tx.onerror = () => {
          try {
            db.close();
          } catch {}
        };
        if (!prefix) {
          const req = store.count();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
          return;
        }

        // Count by prefix via cursor scan (v1).
        const req = store.openCursor();
        let n = 0;
        req.onsuccess = () => {
          const cur = req.result;
          if (!cur) {
            resolve(n);
            return;
          }
          const row = cur.value as StoredEvent;
          if (typeof row.key === "string" && row.key.startsWith(prefix)) {
            n += 1;
          }
          cur.continue();
        };
        req.onerror = () => reject(req.error);
      });
    },
    async put(e) {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.oncomplete = () => {
          try {
            db.close();
          } catch {}
          resolve();
        };
        tx.onerror = () => {
          try {
            db.close();
          } catch {}
          reject(tx.error);
        };
        tx.objectStore(STORE).put(e);
      });
    },
    async delete(key) {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.oncomplete = () => {
          try {
            db.close();
          } catch {}
          resolve();
        };
        tx.onerror = () => {
          try {
            db.close();
          } catch {}
          reject(tx.error);
        };
        tx.objectStore(STORE).delete(key);
      });
    },
    async update(e) {
      return this.put(e);
    },
    async getDue(limit, nowIso, prefix) {
      const db = await openDb();
      const now = nowIso;

      return new Promise((resolve, reject) => {
        const results: StoredEvent[] = [];
        const tx = db.transaction(STORE, "readonly");
        const store = tx.objectStore(STORE);
        const req = store.openCursor();

        tx.oncomplete = () => {
          try {
            db.close();
          } catch {}
        };
        tx.onerror = () => {
          try {
            db.close();
          } catch {}
        };

        req.onsuccess = () => {
          const cur = req.result;
          if (!cur) {
            resolve(results.slice(0, limit));
            return;
          }

          const row = cur.value as StoredEvent;
          if (prefix && (!row.key || !row.key.startsWith(prefix))) {
            cur.continue();
            return;
          }
          const due = !row.nextAttemptAt || row.nextAttemptAt <= now;
          if (due) {
            results.push(row);
          }

          if (results.length >= limit) {
            resolve(results);
            return;
          }

          cur.continue();
        };

        req.onerror = () => reject(req.error);
      });
    },
    async deleteOlderThan(cutoffIso) {
      const db = await openDb();
      const cutoff = cutoffIso;

      return new Promise<number>((resolve, reject) => {
        let deleted = 0;
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const req = store.openCursor();

        tx.oncomplete = () => {
          try {
            db.close();
          } catch {}
          resolve(deleted);
        };
        tx.onerror = () => {
          try {
            db.close();
          } catch {}
          reject(tx.error);
        };

        req.onsuccess = () => {
          const cur = req.result;
          if (!cur) return;

          const row = cur.value as StoredEvent;
          if (row?.firstSeenAt && row.firstSeenAt < cutoff) {
            store.delete(cur.primaryKey);
            deleted += 1;
          }
          cur.continue();
        };

        req.onerror = () => reject(req.error);
      });
    },
  };
}

async function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "key" });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
