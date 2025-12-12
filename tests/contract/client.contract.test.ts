import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  init,
  track,
  flush,
  getDiagnostics,
  createClient,
} from "@aiur-io/core";
import type { AiurEvent, AiurTransport } from "@aiur-io/core";

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function makeTransport(impl: Partial<AiurTransport>): AiurTransport {
  if (!impl.send && !impl.sendBatch) {
    throw new Error("transport must implement send or sendBatch");
  }
  return {
    send: impl.send ?? (async () => {}),
    sendBatch: impl.sendBatch,
    flush: impl.flush,
  };
}

beforeEach(() => {
  // Reset singleton between tests by re-initing with a fresh config each time.
  // (client.ts initInternal clears queues and diagnostics)
});

afterEach(() => {
  vi.useRealTimers();
  // Clean up any browser shims installed by tests.
  // @ts-expect-error
  delete globalThis.window;
  // @ts-expect-error
  delete globalThis.document;
});

describe("Aiur SDK v1 contract tests (production guarantees)", () => {
  it("emits UUID v4 eventId and batchId (v1)", async () => {
    const seen: { batchId?: string; eventIds: string[] } = { eventIds: [] };
    const transport = makeTransport({
      async sendBatch(events, meta) {
        seen.batchId = meta.batchId;
        seen.eventIds.push(...events.map((e) => e.eventId));
        return { accepted: events.map((e) => e.eventId), rejected: [] };
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    track("ui.click", { a: 1 });
    await flush();

    expect(seen.batchId).toBeTruthy();
    expect(UUID_V4_RE.test(seen.batchId!)).toBe(true);
    expect(seen.eventIds.length).toBe(1);
    expect(UUID_V4_RE.test(seen.eventIds[0]!)).toBe(true);
  });

  it("ACK-driven deletion: accepted events leave the queue (in-memory path)", async () => {
    const transport = makeTransport({
      async sendBatch(events) {
        return { accepted: events.map((e) => e.eventId), rejected: [] };
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    track("demo.one", { n: 1 });
    track("demo.two", { n: 2 });

    await flush();

    const diag = getDiagnostics();
    expect(diag.queue.inMemoryDepth).toBe(0);
    expect(diag.delivery.acceptedLast).toBe(2);
    expect(diag.delivery.rejectedLast).toBe(0);
  });

  it("at-least-once attempt within flush window: retries reuse the same eventId", async () => {
    const calls: Array<{ attempt: number; eventIds: string[] }> = [];
    let attempt = 0;

    const transport = makeTransport({
      async sendBatch(events) {
        attempt += 1;
        calls.push({ attempt, eventIds: events.map((e) => e.eventId) });
        if (attempt === 1) {
          const err: any = new Error("transient");
          err.status = 503;
          throw err;
        }
        return { accepted: events.map((e) => e.eventId), rejected: [] };
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    track("demo.retry", { ok: true });
    await flush();

    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls[0].eventIds.length).toBe(1);
    expect(calls[1].eventIds.length).toBe(1);
    expect(calls[0].eventIds[0]).toBe(calls[1].eventIds[0]); // stable across retries

    const diag = getDiagnostics();
    expect(diag.queue.inMemoryDepth).toBe(0);
    expect(diag.delivery.lastAckAt).toBeTruthy();
  });

  it("permanent auth/config errors reject and do not retry (401/403)", async () => {
    let calls = 0;
    const transport = makeTransport({
      async sendBatch() {
        calls += 1;
        const err: any = new Error("unauthorized");
        err.status = 401;
        throw err;
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    track("demo.auth", { a: 1 });
    await flush();

    expect(calls).toBe(1);
    const diag = getDiagnostics();
    expect(diag.queue.inMemoryDepth).toBe(0);
    expect(diag.delivery.rejectedLast).toBe(1);
    expect(diag.delivery.lastHttpStatus).toBe(401);
  });

  it("413 payload too large splits and retries smaller batches (best-effort)", async () => {
    const batchSizes: number[] = [];
    const acceptedIds: string[] = [];

    const transport = makeTransport({
      async sendBatch(events) {
        batchSizes.push(events.length);
        if (events.length > 1) {
          const err: any = new Error("too large");
          err.status = 413;
          throw err;
        }
        acceptedIds.push(events[0].eventId);
        return { accepted: [events[0].eventId], rejected: [] };
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    track("demo.big.1", { n: 1 });
    track("demo.big.2", { n: 2 });
    await flush();

    // First attempt tries a batch; then splits into singletons.
    expect(batchSizes[0]).toBe(2);
    expect(batchSizes).toContain(1);
    expect(acceptedIds.length).toBe(2);

    const diag = getDiagnostics();
    expect(diag.queue.inMemoryDepth).toBe(0);
    expect(diag.delivery.acceptedLast).toBeGreaterThan(0);
  });

  it("invalid payload is a permanent local rejection and increments diagnostics", async () => {
    const transport = makeTransport({
      async sendBatch(events) {
        // If payload makes it here, accept (but serialization should fail first).
        return { accepted: events.map((e) => e.eventId), rejected: [] };
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    // BigInt cannot be JSON-stringified.
    track("demo.invalid", { bad: BigInt(1) as any });
    await flush();

    const diag = getDiagnostics();
    expect(diag.queue.inMemoryDepth).toBe(0);
    expect(diag.delivery.rejectedLast).toBe(1);
    expect(diag.delivery.droppedInvalidPayload).toBe(1);
  });

  it("honors retryAfterMs for in-memory retries (does not hot-loop)", async () => {
    vi.useFakeTimers();

    let calls = 0;
    const transport = makeTransport({
      async sendBatch() {
        calls += 1;
        const err: any = new Error("rate limited");
        err.status = 429;
        err.retryAfterMs = 10_000;
        throw err;
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    track("demo.rate", { a: 1 });

    // First flush attempts once, then times out best-effort (10s window).
    const p1 = flush();
    await vi.advanceTimersByTimeAsync(10_200);
    await p1;

    expect(calls).toBe(1);
    expect(getDiagnostics().queue.inMemoryDepth).toBe(1);

    // Advance past retryAfter and flush again → another attempt occurs.
    const p2 = flush();
    await vi.advanceTimersByTimeAsync(10_200);
    await p2;
    expect(calls).toBe(2);
  });

  it("URL sanitization: web.url/referrer strip query and hash (browser shim)", async () => {
    // Minimal browser shim to trigger isBrowser() path.
    globalThis.window = {
      location: {
        href: "https://example.com/path?a=1#frag",
        pathname: "/path",
        search: "?a=1&utm_source=x",
      },
      navigator: { userAgent: "ua", language: "en" },
      screen: { width: 100, height: 200 },
      innerWidth: 300,
      innerHeight: 400,
      localStorage: {
        getItem: () => null,
        setItem: () => {},
      },
      sessionStorage: {
        getItem: () => null,
        setItem: () => {},
      },
      setInterval: () => 0,
      addEventListener: () => {},
      history: { pushState: () => {}, replaceState: () => {} },
    } as any;

    globalThis.document = {
      referrer: "https://ref.example.com/r?token=secret#x",
      title: "T",
      visibilityState: "visible",
      addEventListener: () => {},
      body: {},
      documentElement: {},
    } as any;

    let captured: AiurEvent | null = null;
    const transport = makeTransport({
      async sendBatch(events) {
        captured = events[0];
        return { accepted: events.map((e) => e.eventId), rejected: [] };
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    track("page.view", {});
    await flush();

    expect(captured).toBeTruthy();
    expect(captured!.context?.web?.url).toBe("https://example.com/path");
    expect(captured!.context?.web?.referrer).toBe("https://ref.example.com/r");
    expect(captured!.context?.marketing?.utm?.source).toBe("x");
  });

  it("createClient identity is isolated (no identity bleed across instances)", async () => {
    const sent: AiurEvent[] = [];
    const transport = makeTransport({
      async sendBatch(events) {
        sent.push(...events);
        return { accepted: events.map((e) => e.eventId), rejected: [] };
      },
    });

    const a = createClient({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });
    const b = createClient({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    a.identify("user_A", { plan: "pro" });
    a.track("a.event", { a: 1 });
    b.track("b.event", { b: 2 });

    await a.flush();
    await b.flush();

    const aEvent = sent.find((e) => e.type === "a.event");
    const bEvent = sent.find((e) => e.type === "b.event");

    expect(aEvent?.user?.id).toBe("user_A");
    // b never identified; must not inherit A's userId
    expect(bEvent?.user?.id).toBeUndefined();
  });

  it("payload immutability: mutating properties after track() does not change sent payload", async () => {
    let captured: AiurEvent | null = null;
    const transport = makeTransport({
      async sendBatch(events) {
        captured = events[0];
        return { accepted: events.map((e) => e.eventId), rejected: [] };
      },
    });

    init({
      publicKey: "aiur_pk_test_demo",
      transport,
      debug: true,
    });

    const props: any = { n: 1, nested: { x: 1 } };
    track("immut.test", props);
    // mutate after track
    props.n = 999;
    props.nested.x = 999;

    await flush();

    expect(captured).toBeTruthy();
    // shallow clone guarantees top-level immutability
    expect(captured!.properties?.n).toBe(1);
    // nested is not deep-cloned in v1 (explicitly documenting behavior via test)
    expect((captured!.properties as any)?.nested?.x).toBe(999);
  });
});
