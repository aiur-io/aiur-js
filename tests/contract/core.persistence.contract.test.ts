import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { indexedDB as fdb, IDBKeyRange } from "fake-indexeddb";
import { init, track, flush, getDiagnostics } from "@aiur-io/core";
import type { AiurTransport } from "@aiur-io/core";

const DB_NAME = "aiur_sdk";
const STORE = "events";

let openDbs: IDBDatabase[] = [];

function installBrowserShims(): void {
  // IndexedDB (persistence path)
  // @ts-ignore
  globalThis.indexedDB = fdb;
  // @ts-ignore
  globalThis.IDBKeyRange = IDBKeyRange;

  // Minimal browser surface to pass isBrowser() checks in the SDK
  // @ts-ignore
  globalThis.window = {
    location: {
      href: "https://example.com/path?x=1#h",
      pathname: "/path",
      search: "?x=1&utm_source=test",
      origin: "https://example.com",
    },
    navigator: { userAgent: "ua", language: "en" },
    screen: { width: 1200, height: 800 },
    innerWidth: 1000,
    innerHeight: 700,
    localStorage: (() => {
      const m = new Map<string, string>();
      return {
        getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
        setItem: (k: string, v: string) => {
          m.set(k, v);
        },
        removeItem: (k: string) => {
          m.delete(k);
        },
      };
    })(),
    sessionStorage: (() => {
      const m = new Map<string, string>();
      return {
        getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
        setItem: (k: string, v: string) => {
          m.set(k, v);
        },
        removeItem: (k: string) => {
          m.delete(k);
        },
      };
    })(),
    setInterval: () => 0,
    addEventListener: () => {},
    history: { pushState: () => {}, replaceState: () => {} },
  } as any;

  // @ts-ignore
  globalThis.document = {
    referrer: "https://ref.example.com/r?token=secret#x",
    title: "T",
    visibilityState: "visible",
    addEventListener: () => {},
    body: {},
    documentElement: {},
  } as any;
}

async function openAiurDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = fdb.open(DB_NAME, 1);
    req.onsuccess = () => {
      openDbs.push(req.result);
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}

async function forceAllPersistedDue(): Promise<void> {
  const db = await openAiurDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const cur = store.openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c) {
        // Cursor exhausted, transaction will complete
        return;
      }
      const row = c.value as any;
      // Make due immediately by clearing/rewinding scheduling fields.
      delete row.nextAttemptAt;
      row.attempts = row.attempts ?? 0;
      store.put(row);
      c.continue();
    };
    cur.onerror = () => reject(cur.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function deleteAiurDb(): Promise<void> {
  await new Promise<void>((resolve) => {
    const req = fdb.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve(); // best-effort
    req.onblocked = () => resolve(); // best-effort
  });
}

function makeTransport(impl: Partial<AiurTransport>): AiurTransport {
  return {
    send: impl.send ?? (async () => {}),
    sendBatch: impl.sendBatch,
    flush: impl.flush,
  };
}

beforeEach(async () => {
  installBrowserShims();
  await deleteAiurDb();
  openDbs = [];
});

afterEach(async () => {
  // Close any DB handles opened during the test to avoid deleteDatabase blocking.
  for (const db of openDbs) {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
  await deleteAiurDb();
  // @ts-ignore
  delete globalThis.window;
  // @ts-ignore
  delete globalThis.document;
  // @ts-ignore
  delete globalThis.indexedDB;
  // @ts-ignore
  delete globalThis.IDBKeyRange;
  openDbs = [];
});

describe("Aiur SDK v1 persistence contract (IndexedDB)", () => {
  it("persists events while offline and delivers after 'reload' when transport recovers", async () => {
    let attempt = 0;
    const accepted: string[] = [];

    // Phase 1: offline / failing transport (503)
    const failing = makeTransport({
      async sendBatch() {
        attempt += 1;
        const err: any = new Error("transient");
        err.status = 503;
        throw err;
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport: failing,
      debug: true,
    });

    track("offline.one", { n: 1 });
    track("offline.two", { n: 2 });

    // Best-effort flush attempt will fail; events must remain persisted.
    await flush();

    const d1 = getDiagnostics();
    // In browser persistence path, queue should not rely on in-memory for durability.
    // persistedDepth is best-effort; assert it is >= 1 when available.
    expect(d1.queue.inMemoryDepth).toBe(0);
    expect((d1.queue.persistedDepth ?? 0) >= 1).toBe(true);

    // Phase 2: simulate reload by re-init with working transport.
    const working = makeTransport({
      async sendBatch(events) {
        accepted.push(...events.map((e) => e.eventId));
        return { accepted: events.map((e) => e.eventId), rejected: [] };
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport: working,
      debug: true,
    });

    // Offline flush scheduled nextAttemptAt with backoff. For this test,
    // force persisted rows to be due immediately so we can verify durability
    // and ACK-driven deletion deterministically.
    await forceAllPersistedDue();

    // init() triggers a best-effort flush; also call flush() to deterministically drain.
    await flush();

    expect(accepted.length).toBe(2);

    const d2 = getDiagnostics();
    expect(d2.queue.inMemoryDepth).toBe(0);
    expect(d2.delivery.acceptedLast).toBe(2);
    expect(d2.delivery.rejectedLast).toBe(0);

    // persistedDepth should be 0 after ACK-driven deletion (best-effort count).
    expect(d2.queue.persistedDepth ?? 0).toBe(0);
  });

  it("bounded durability: drops persisted events after max attempts (retention window)", async () => {
    // Transport always fails transiently.
    const transport = makeTransport({
      async sendBatch() {
        const err: any = new Error("transient");
        err.status = 503;
        throw err;
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
      // Keep window tiny so test runs fast.
      maxPersistAttempts: 1,
      maxPersistAgeMs: 60_000,
    });

    track("drop.me", { n: 1 });

    // First flush: attempt 0 -> schedule retry (attempts becomes 1)
    await flush();
    // Force due and flush again: attempts=1 triggers drop by max attempts.
    await forceAllPersistedDue();
    await flush();

    const d = getDiagnostics();
    // No queue left (dropped)
    expect(d.queue.persistedDepth ?? 0).toBe(0);
    expect(d.delivery.droppedPersistMaxAttempts).toBe(1);
  });
});
