/**
 * @aiur-io/core
 * Core client implementation for the Aiur JavaScript/TypeScript SDK.
 *
 * Responsibilities:
 *   - Maintain singleton client state (config, identity, session).
 *   - Provide init(), track(), identify(), emit().
 *   - Enrich events with basic context where possible (web, device, session).
 *   - Expose refreshConfig() and getConfig() stubs for SdkConfig integration.
 *
 * This implementation is intentionally conservative and safe-by-default:
 *   - If init()/initServer() has not been called, track/identify/emit no-op
 *     and log a clear error once.
 *   - If no transport is available when sending, events are dropped after
 *     logging an error once.
 *   - No sensitive form values are auto-captured (those are handled at higher layers).
 *
 * NOTE: Authentication hooks (getAuthToken, tokenOverride) are wired via
 *       resolveAuthToken() and attached to event.auth.token before sending.
 */

import type {
  AiurConfig,
  AiurEvent,
  AiurContext,
  AiurUser,
  AiurSource,
  AiurAuth,
  AiurTransport,
  TrackOptions,
  IdentifyOptions,
  SdkConfig,
  AiurUtm,
  AiurClickIds,
  AuthTokenResult,
  AiurDiagnostics,
} from "./types";
import { fetchSdkConfig } from "./config";
import { createBrowserTransport, createServerTransport } from "./transport";
import {
  createBrowserPersistAdapter,
  type PersistAdapter,
  type StoredEvent,
} from "./persist";
import { validateConfig, validateSdkConfig } from "./validate";
import { resolveEventsEndpoint, resolveConfigEndpoint } from "./endpoints";

const SDK_NAME = "aiur-js-core";
// This can be replaced at build time via injection if desired.
const SDK_VERSION = "1.0.0";

const MAX_PERSIST_ATTEMPTS = 20;
const MAX_PERSIST_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const FLUSH_LIMIT = 50;
const FLUSH_TICK_MS = 5000;
const CONFIG_REFRESH_MS = 10 * 60 * 1000; // 10 minutes

let refreshConfigInFlight: Promise<void> | null = null;

let browserFlushHooksInstalled = false;
let browserConfigHooksInstalled = false;

type InternalState = {
  config: AiurConfig | null;
  sdkConfig: SdkConfig | null;
  initialized: boolean;
  anonymousId: string | null;
  userId: string | null;
  sequence: number;
  authToken: {
    token: string;
    expiresAt?: number;
  } | null;
  sessionId: string | null;
  sessionStartedAt: string | null;
  transport: AiurTransport | null;
  persist: PersistAdapter | null;
  flushing: boolean;
  flushPending: boolean;
  flushScheduled: boolean;
  inflight: number;
  enqueueWaiters: Array<() => void>;
  inMemoryQueue: AiurEvent[];
  memAttempt: number;
  memNextAttemptAtMs: number | null;
  memBackoffHinted: boolean;
  diag: {
    lastFlushAt?: string;
    lastError?: string;
    lastHttpStatus?: number;
    lastAckAt?: string;
    acceptedLast?: number;
    rejectedLast?: number;
    droppedInvalidPayload?: number;
    droppedPersistMaxAttempts?: number;
    droppedPersistMaxAge?: number;
    sdkConfigFetchedAt?: string;
    persistedDepth?: number;
  };
};

function createInternalState(): InternalState {
  return {
    config: null,
    sdkConfig: null,
    initialized: false,
    anonymousId: null,
    userId: null,
    sequence: 0,
    authToken: null,
    sessionId: null,
    sessionStartedAt: null,
    transport: null,
    persist: null,
    flushing: false,
    flushPending: false,
    flushScheduled: false,
    inflight: 0,
    enqueueWaiters: [],
    inMemoryQueue: [],
    memAttempt: 0,
    memNextAttemptAtMs: null,
    memBackoffHinted: false,
    diag: {},
  };
}

const state: InternalState = createInternalState();

let hasWarnedNotInitialized = false;
let hasWarnedNoTransport = false;

/**
 * Create a server-safe instance client with isolated state.
 *
 * This is the recommended approach for server-side usage, as it prevents
 * identity bleed between requests. Browser users can continue using the
 * singleton init()/track() pattern for convenience.
 */
export function createClient(config: AiurConfig) {
  const localState = createInternalState();
  initInternal(localState, config, !isBrowser());

  return {
    track: (
      type: string,
      props?: Record<string, unknown>,
      opts?: TrackOptions
    ) => trackInternal(localState, type, props, opts),
    identify: (
      userId: string,
      traits?: Record<string, unknown>,
      opts?: IdentifyOptions
    ) => identifyInternal(localState, userId, traits, opts),
    emit: (event: AiurEvent) => emitInternal(localState, event),
    flush: () => flushUntilIdle(localState, { timeoutMs: 10000 }),
  };
}

/**
 * Initialize the Aiur client with Nexus config.
 * Idempotent: subsequent calls overwrite the previous configuration.
 */
export function init(config: AiurConfig): void {
  initInternal(state, config);
}

/**
 * Server-side initialization helper.
 *
 * Intended for Node/Edge/server runtimes. Uses a server-oriented transport
 * and applies the same publicKey header for authenticated ingestion.
 */
export function initServer(config: AiurConfig): void {
  initInternal(state, config, true);
}

/**
 * Internal initialization helper shared by init() and createClient().
 */
function initInternal(
  localState: InternalState,
  config: AiurConfig,
  useServerTransport = false
): void {
  const v = validateConfig(config);
  if (!v.ok) {
    const debug = (config as any)?.debug === true;
    if (debug && typeof console !== "undefined" && console.error) {
      console.error("Aiur: invalid config", v.error);
    }
    Object.assign(localState, createInternalState());
    localState.diag.lastError = v.error;
    return;
  }

  localState.config = { ...config };
  localState.initialized = true;
  localState.authToken = null;
  localState.sessionId = null;
  localState.sessionStartedAt = null;
  localState.sequence = 0;
  localState.inMemoryQueue = [];
  localState.flushing = false;
  localState.flushPending = false;
  localState.flushScheduled = false;
  localState.inflight = 0;
  localState.memAttempt = 0;
  localState.memNextAttemptAtMs = null;
  localState.memBackoffHinted = false;
  localState.enqueueWaiters = [];
  localState.diag = {};

  const endpoint = resolveEventsEndpoint(config);
  localState.transport =
    config.transport ??
    (useServerTransport
      ? createServerTransport(config, endpoint)
      : createBrowserTransport(config, endpoint));

  if (isBrowser()) {
    const adapter = createBrowserPersistAdapter();
    localState.persist = adapter.isAvailable() ? adapter : null;
  } else {
    localState.persist = null;
  }

  // Ensure we have an anonymousId for this session (browser only).
  if (isBrowser()) {
    ensureAnonymousId(localState);
  }

  // Best-effort: fetch remote SdkConfig in the background (only for singleton).
  if (localState === state) {
    void refreshConfig();
  }

  // Garbage-collect old persisted rows (all keys) by retention window.
  if (localState.persist && localState.persist.isAvailable()) {
    void garbageCollectPersisted(localState);
  }

  // Browser-only: install in-memory retry triggers and lifecycle flush hooks once.
  if (localState === state && isBrowser() && !browserFlushHooksInstalled) {
    browserFlushHooksInstalled = true;
    installBrowserFlushHooks();
  }

  // Browser-only: install config refresh cadence once (singleton only).
  if (localState === state && isBrowser() && !browserConfigHooksInstalled) {
    browserConfigHooksInstalled = true;
    installBrowserConfigHooks();
  }

  // Best-effort: flush any persisted backlog from prior sessions.
  void flushInternal(localState);
}

/**
 * Emit a high-level event type with properties.
 */
export function track(
  type: string,
  properties?: Record<string, unknown>,
  options?: TrackOptions
): void {
  trackInternal(state, type, properties, options);
}

function trackInternal(
  localState: InternalState,
  type: string,
  properties?: Record<string, unknown>,
  options?: TrackOptions
): void {
  if (!localState.initialized || !localState.config) {
    logNotInitializedOnce();
    return;
  }
  const event = buildEvent(localState, type, properties, options);
  dispatch(localState, event, options);
}

/**
 * Associate a stable user identifier and optional traits.
 *
 * For now, traits are not persisted automatically; they are expected to be
 * included by callers in subsequent track() calls as needed.
 */
export function identify(
  userId: string,
  _traits?: Record<string, unknown>,
  options?: IdentifyOptions
): void {
  identifyInternal(state, userId, _traits, options);
}

function identifyInternal(
  localState: InternalState,
  userId: string,
  _traits?: Record<string, unknown>,
  options?: IdentifyOptions
): void {
  if (!localState.initialized || !localState.config) {
    logNotInitializedOnce();
    return;
  }

  localState.userId = userId;

  if (options?.anonymousId) {
    localState.anonymousId = options.anonymousId;
  }

  // Emit a dedicated identify event so downstream systems can react.
  const identifyEvent = buildEvent(localState, "user.identify", _traits ?? {}, {
    userId,
    anonymousId: options?.anonymousId,
  });
  dispatch(localState, identifyEvent);
}

/**
 * Emit a fully constructed AiurEvent as-is.
 */
export function emit(event: AiurEvent): void {
  emitInternal(state, event);
}

function emitInternal(localState: InternalState, event: AiurEvent): void {
  if (!localState.initialized || !localState.config) {
    logNotInitializedOnce();
    return;
  }
  dispatch(localState, event);
}

/**
 * Fetch and cache the remote SdkConfig for the current client configuration.
 *
 * If no config is available or the fetch fails, sdkConfig remains unchanged.
 */
export async function refreshConfig(): Promise<void> {
  const cfg = state.config;
  if (!cfg) return;

  if (refreshConfigInFlight) return refreshConfigInFlight;

  refreshConfigInFlight = (async () => {
    const result = await fetchSdkConfig(cfg);
    if (!result.ok) {
      // Best-effort: ignore errors and leave previous sdkConfig as-is.
      return;
    }

    state.sdkConfig = validateSdkConfig(result.config) ?? null;
    state.diag.sdkConfigFetchedAt = new Date().toISOString();
  })();

  try {
    await refreshConfigInFlight;
  } finally {
    refreshConfigInFlight = null;
  }
}

/**
 * Access the last fetched SdkConfig, if any.
 */
export function getConfig(): SdkConfig | null {
  return state.sdkConfig;
}

export async function flush(): Promise<void> {
  await flushUntilIdle(state, { timeoutMs: 10000 });
}

export function getDiagnostics(): AiurDiagnostics {
  const cfg = state.config;
  const endpoint = resolveEventsEndpoint(cfg ?? undefined);
  const configEndpoint = resolveConfigEndpoint(endpoint);

  return {
    initialized: state.initialized,
    publicKeyPresent: !!cfg?.publicKey,
    endpoint,
    configEndpoint,
    queue: {
      inMemoryDepth: state.inMemoryQueue.length,
      persistedDepth: state.diag.persistedDepth,
      flushing: state.flushing,
      lastFlushAt: state.diag.lastFlushAt,
    },
    delivery: {
      lastError: state.diag.lastError,
      lastHttpStatus: state.diag.lastHttpStatus,
      droppedInvalidPayload: state.diag.droppedInvalidPayload,
      droppedPersistMaxAttempts: state.diag.droppedPersistMaxAttempts,
      droppedPersistMaxAge: state.diag.droppedPersistMaxAge,
      lastAckAt: state.diag.lastAckAt,
      acceptedLast: state.diag.acceptedLast,
      rejectedLast: state.diag.rejectedLast,
    },
    sdkConfig: {
      loaded: !!state.sdkConfig,
      version: state.sdkConfig?.version,
      lastFetchedAt: state.diag.sdkConfigFetchedAt,
    },
  };
}

function maybeFreezeEvent(st: InternalState, event: AiurEvent): void {
  if (!st.config?.debug) return;
  try {
    if (event.properties && typeof event.properties === "object") {
      Object.freeze(event.properties);
    }
    if (event.context && typeof event.context === "object") {
      Object.freeze(event.context);
    }
    if (event.user && typeof event.user === "object") {
      Object.freeze(event.user);
    }
    Object.freeze(event);
  } catch {
    // ignore freeze failures
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Build an AiurEvent from the given parameters and current internal state.
 */
function buildEvent(
  localState: InternalState,
  type: string,
  properties?: Record<string, unknown>,
  options?: TrackOptions
): AiurEvent {
  const now = options?.timestamp ?? new Date().toISOString();
  const cfg = localState.config;

  const user: AiurUser | undefined = buildUser(localState, options);
  const context: AiurContext | undefined = buildContext(localState, options);
  const source: AiurSource = {
    sdkName: SDK_NAME,
    sdkVersion: SDK_VERSION,
    env: cfg?.env,
  };

  // Authentication is intentionally not wired yet.
  // This placeholder is present to allow future server-assisted auth.
  const auth: AiurAuth | undefined = undefined;

  // Freeze payload shape at creation time (shallow clone) so retries reuse the
  // same logical data even if caller mutates their input objects later.
  const props = properties ? { ...properties } : {};

  const event: AiurEvent = {
    version: 1,
    eventId: generateId(),
    type,
    timestamp: now,
    user,
    context,
    properties: props,
    source,
    auth,
  };

  return event;
}

/**
 * Determine user identity to attach to the event.
 */
function buildUser(
  localState: InternalState,
  options?: TrackOptions
): AiurUser | undefined {
  const id = options?.userId ?? localState.userId ?? undefined;

  const anonymousId =
    options?.anonymousId ??
    localState.anonymousId ??
    (isBrowser() ? ensureAnonymousId(localState) : undefined);

  if (!id && !anonymousId) {
    return undefined;
  }

  const user: AiurUser = {};
  if (id) user.id = id;
  if (anonymousId) user.anonymousId = anonymousId;
  return user;
}

/**
 * Build context envelope for the current environment.
 */
function buildContext(
  localState: InternalState,
  options?: TrackOptions
): AiurContext | undefined {
  const base: AiurContext = {};

  if (isBrowser()) {
    const w = window as Window & typeof globalThis;

    // web.*
    base.web = {
      url: sanitizeUrl(w.location?.href),
      path: w.location?.pathname,
      referrer: sanitizeUrl(document.referrer) || null,
      title: document.title || null,
    };

    // marketing.*
    const params = new URLSearchParams(w.location?.search ?? "");
    base.marketing = {
      utm: extractUtm(params),
      clickIds: extractClickIds(params),
    };

    // device.*
    base.device = {
      userAgent: w.navigator?.userAgent,
      language: w.navigator?.language,
      timezoneOffsetMinutes: new Date().getTimezoneOffset() * -1,
      screen: w.screen
        ? {
            width: w.screen.width,
            height: w.screen.height,
          }
        : undefined,
      viewport:
        w.innerWidth && w.innerHeight
          ? {
              width: w.innerWidth,
              height: w.innerHeight,
            }
          : undefined,
    };

    // session.*
    const session = ensureSession(localState);
    base.session = {
      sessionId: session.id,
      pageViewId: getPageViewId(localState),
      sequence: ++localState.sequence,
      startedAt: session.startedAt,
    };
  }

  // Apply context overrides if provided.
  if (options?.contextOverrides) {
    const overrides =
      options.contextOverrides && typeof options.contextOverrides === "object"
        ? { ...(options.contextOverrides as Record<string, unknown>) }
        : {};
    return {
      ...base,
      ...overrides,
    } as AiurContext;
  }

  return base;
}

/**
 * Dispatch an event for sending.
 * Auth tokens (if configured) are attached just before sending.
 */
function dispatch(
  localState: InternalState,
  event: AiurEvent,
  options?: TrackOptions
): void {
  localState.inflight += 1;
  void dispatchWithAuth(localState, event, options)
    .catch(() => {
      // errors are surfaced via diagnostics in enqueue/flush paths
    })
    .finally(() => {
      localState.inflight -= 1;
      if (localState.inflight === 0) {
        // Notify any flush waiters that inflight has fully settled.
        const waiters = localState.enqueueWaiters;
        localState.enqueueWaiters = [];
        waiters.forEach((fn) => fn());
      }
    });
}

/**
 * Attach auth token (if available) and enqueue the event.
 */
async function dispatchWithAuth(
  localState: InternalState,
  event: AiurEvent,
  options?: TrackOptions
): Promise<void> {
  const token = await resolveAuthToken(localState, options);
  if (token) {
    event.auth = { ...(event.auth ?? {}), token };
  }

  maybeFreezeEvent(localState, event);
  await enqueue(localState, event);
}

/**
 * Resolve the effective auth token for an event, honoring:
 *   - per-call tokenOverride, and
 *   - cached getAuthToken() result with optional expiry.
 */
async function resolveAuthToken(
  localState: InternalState,
  options?: TrackOptions
): Promise<string | null> {
  if (options?.tokenOverride) {
    return options.tokenOverride;
  }

  const cfg = localState.config;
  if (!cfg?.getAuthToken) {
    return null;
  }

  const now = Date.now();
  const cached = localState.authToken;
  if (cached && (cached.expiresAt === undefined || cached.expiresAt > now)) {
    return cached.token;
  }

  let result: AuthTokenResult;
  try {
    result = await cfg.getAuthToken();
  } catch {
    localState.authToken = null;
    return null;
  }

  if (!result) {
    localState.authToken = null;
    return null;
  }

  if (typeof result === "string") {
    localState.authToken = { token: result };
    return result;
  }

  const { token, expiresAt } = result;
  let expiresAtMs: number | undefined;
  if (typeof expiresAt === "number") {
    expiresAtMs = expiresAt;
  } else if (typeof expiresAt === "string") {
    const parsed = Date.parse(expiresAt);
    if (!Number.isNaN(parsed)) {
      expiresAtMs = parsed;
    }
  }

  localState.authToken = { token, expiresAt: expiresAtMs };
  return token;
}

function requestFlush(st: InternalState): void {
  if (st.flushScheduled) return;
  st.flushScheduled = true;

  const run = () => {
    st.flushScheduled = false;
    void flushInternal(st);
  };

  // Coalesce multiple enqueue() calls into a single flush on next tick.
  // Browser: queueMicrotask if present. Node: queueMicrotask exists too.
  if (typeof queueMicrotask === "function") {
    queueMicrotask(run);
    return;
  }

  // Fallback: setTimeout 0.
  if (typeof setTimeout === "function") {
    setTimeout(run, 0);
    return;
  }

  // Last resort: run immediately.
  run();
}

/**
 * Enqueue an event for sending via the transport queue.
 */
async function enqueue(st: InternalState, event: AiurEvent): Promise<void> {
  if (!st.transport) {
    logNoTransportOnce();
    return;
  }

  const nowIso = new Date().toISOString();
  let persisted = false;
  const publicKey = st.config?.publicKey;
  const nsKey = publicKey ? `${publicKey}::${event.eventId}` : event.eventId;

  // Persist best-effort (browser). If persistence succeeds, it becomes the
  // source of truth for retries (do not also queue in-memory).
  if (st.persist && st.persist.isAvailable()) {
    const stored: StoredEvent = {
      key: nsKey,
      event,
      attempts: 0,
      firstSeenAt: nowIso,
    };
    try {
      await st.persist.put(stored);
      persisted = true;
    } catch (err: any) {
      if (st.config?.debug && typeof console !== "undefined" && console.warn) {
        console.warn("Aiur: persist put failed", err?.message ?? err);
      }
    }
  }

  if (!persisted) {
    st.inMemoryQueue.push(event);
  }

  requestFlush(st);
}

/**
 * Flush queued events to the transport.
 * This is called automatically when events are enqueued, and can be
 * called explicitly via client.flush() for server-side usage.
 */
async function flushInternal(st: InternalState): Promise<void> {
  if (st.flushing) {
    st.flushPending = true;
    return;
  }
  if (!st.transport) return;
  st.flushing = true;
  st.flushPending = false;

  const debug = !!st.config?.debug;
  const nowIso = new Date().toISOString();

  try {
    const maxAttempts =
      typeof st.config?.maxPersistAttempts === "number"
        ? st.config!.maxPersistAttempts!
        : MAX_PERSIST_ATTEMPTS;
    const maxAgeMs =
      typeof st.config?.maxPersistAgeMs === "number"
        ? st.config!.maxPersistAgeMs!
        : MAX_PERSIST_AGE_MS;

    // 1) Flush persisted due events (browser durability path)
    const canPersist = !!(st.persist && st.persist.isAvailable());
    if (canPersist) {
      let due: StoredEvent[] = [];
      try {
        const prefix = st.config?.publicKey
          ? `${st.config.publicKey}::`
          : undefined;
        due = await st.persist!.getDue(FLUSH_LIMIT, nowIso, prefix);
      } catch {
        due = [];
      }

      if (due.length > 0) {
        const events = due.map((d) => d.event);
        const ack = await flushBatchEvents(st, events);
        st.diag.lastAckAt = new Date().toISOString();
        st.diag.acceptedLast = ack.acceptedCount;
        st.diag.rejectedLast = ack.rejectedCount;
        if (ack.lastError) st.diag.lastError = ack.lastError;

        const accepted = new Set(ack.acceptedIds);
        const rejected = new Map(ack.rejectedIds.map((r) => [r.eventId, r]));
        const droppedInvalidPayload = ack.rejectedIds.filter(
          (r) => r.code === "invalid_payload"
        ).length;
        if (droppedInvalidPayload > 0) {
          st.diag.droppedInvalidPayload =
            (st.diag.droppedInvalidPayload ?? 0) + droppedInvalidPayload;
        }

        for (const row of due) {
          const id = row.event.eventId;

          if (accepted.has(id)) {
            await st.persist!.delete(row.key);
            continue;
          }

          const rej = rejected.get(id);
          if (rej) {
            await st.persist!.delete(row.key);
            if (debug && typeof console !== "undefined" && console.warn) {
              console.warn("Aiur: event rejected", {
                eventId: id,
                code: rej.code,
                message: rej.message,
              });
            }
            continue;
          }

          const attemptsSoFar = row.attempts ?? 0;
          const ageMs = Date.now() - Date.parse(row.firstSeenAt);
          const expiredByAttempts = attemptsSoFar >= maxAttempts;
          const expiredByAge = Number.isFinite(ageMs) && ageMs > maxAgeMs;

          if (expiredByAttempts || expiredByAge) {
            await st.persist!.delete(row.key);
            if (expiredByAttempts) {
              st.diag.droppedPersistMaxAttempts =
                (st.diag.droppedPersistMaxAttempts ?? 0) + 1;
            }
            if (expiredByAge) {
              st.diag.droppedPersistMaxAge =
                (st.diag.droppedPersistMaxAge ?? 0) + 1;
            }
            if (debug && typeof console !== "undefined" && console.warn) {
              console.warn("Aiur: dropping event after retry window", {
                eventId: id,
                attempts: attemptsSoFar,
                firstSeenAt: row.firstSeenAt,
              });
            }
            continue;
          }

          // Not acked: schedule retry
          const attempts = attemptsSoFar + 1;
          const nextAttemptAt = computeNextAttemptIso(
            attempts,
            ack.retryAfterMs
          );
          const updated: StoredEvent = {
            ...row,
            attempts,
            lastAttemptAt: nowIso,
            nextAttemptAt,
            lastError: ack.lastError ?? "retry",
          };
          await st.persist!.update(updated);
        }

        // If we hit the limit, there may be more due work to drain.
        if (due.length === FLUSH_LIMIT) {
          st.flushPending = true;
        }
      }

      // Best-effort diagnostics (cached count)
      try {
        const prefix = st.config?.publicKey
          ? `${st.config.publicKey}::`
          : undefined;
        st.diag.persistedDepth = await st.persist!.count(prefix);
      } catch {
        // ignore
      }
    }

    // 2) Flush any non-persisted in-memory events (server path or IDB failure)
    if (st.inMemoryQueue.length > 0) {
      const nowMs = Date.now();
      const canAttemptMem =
        st.memNextAttemptAtMs == null || st.memNextAttemptAtMs <= nowMs;
      if (!canAttemptMem) {
        // Not time to retry yet; rely on tick/online/visibility signals.
      } else {
        const batch = st.inMemoryQueue.slice(0, FLUSH_LIMIT);
        const ack = await flushBatchEvents(st, batch);
        if (ack.lastError) st.diag.lastError = ack.lastError;

        const accepted = new Set(ack.acceptedIds);
        const rejectedIds = ack.rejectedIds.map((r) => r.eventId);
        const rejected = new Set(rejectedIds);
        const droppedInvalidPayload = ack.rejectedIds.filter(
          (r) => r.code === "invalid_payload"
        ).length;
        if (droppedInvalidPayload > 0) {
          st.diag.droppedInvalidPayload =
            (st.diag.droppedInvalidPayload ?? 0) + droppedInvalidPayload;
        }

        if (accepted.size > 0 || rejected.size > 0) {
          st.inMemoryQueue = st.inMemoryQueue.filter(
            (e) => !accepted.has(e.eventId) && !rejected.has(e.eventId)
          );
          st.memAttempt = 0;
          st.memNextAttemptAtMs = null;
          st.memBackoffHinted = false;
          st.diag.lastAckAt = new Date().toISOString();
          st.diag.acceptedLast = ack.acceptedCount;
          st.diag.rejectedLast = ack.rejectedCount;

          if (st.inMemoryQueue.length > 0) st.flushPending = true;
        } else {
          // Retryable failure with no ack: apply backoff to avoid hot loops.
          st.memAttempt = Math.min(1000, st.memAttempt + 1);
          st.memNextAttemptAtMs =
            Date.now() +
            computeNextAttemptDelayMs(st.memAttempt, ack.retryAfterMs);
          // Only treat this as "do not wait inside flush()" if server hinted.
          st.memBackoffHinted = !!(ack.retryAfterMs && ack.retryAfterMs > 0);
        }
      }
    }

    st.diag.lastFlushAt = new Date().toISOString();
  } catch (err: any) {
    st.diag.lastError = err?.message ?? String(err);
    if (debug && typeof console !== "undefined" && console.warn) {
      console.warn("Aiur: flush failed", st.diag.lastError);
    }
  } finally {
    st.flushing = false;
    if (st.flushPending) {
      st.flushPending = false;
      void flushInternal(st);
    }
  }
}

async function flushBatchEvents(
  st: InternalState,
  events: AiurEvent[]
): Promise<{
  acceptedIds: string[];
  rejectedIds: Array<{ eventId: string; code: string; message?: string }>;
  acceptedCount: number;
  rejectedCount: number;
  retryAfterMs?: number;
  lastError?: string;
}> {
  const transport = st.transport!;
  const batchId = generateId();
  const sentAt = new Date().toISOString();

  try {
    // Preflight serialization for contract correctness across ALL transports.
    // If payload cannot be serialized, treat as permanent local rejection.
    try {
      // This mirrors the actual wire shape when using sendBatch.
      JSON.stringify({
        version: 1,
        batchId,
        sentAt,
        events,
      });
    } catch (err: any) {
      const e: any = new Error(
        `Invalid payload: ${err?.message ?? "could not serialize"}`
      );
      e.status = 400;
      e.aiurCode = "invalid_payload";
      throw e;
    }

    if (transport.sendBatch) {
      const resp = await transport.sendBatch(events, { batchId, sentAt });
      return {
        acceptedIds: resp.accepted ?? [],
        rejectedIds: resp.rejected ?? [],
        acceptedCount: (resp.accepted ?? []).length,
        rejectedCount: (resp.rejected ?? []).length,
        retryAfterMs: resp.retryAfterMs,
      };
    }

    // Fallback: send individually; accept only those that succeed
    const accepted: string[] = [];
    for (const e of events) {
      // eslint-disable-next-line no-await-in-loop
      await transport.send(e);
      accepted.push(e.eventId);
    }
    return {
      acceptedIds: accepted,
      rejectedIds: [],
      acceptedCount: accepted.length,
      rejectedCount: 0,
    };
  } catch (err: any) {
    const status = err?.status;
    st.diag.lastHttpStatus = typeof status === "number" ? status : undefined;
    const retryAfterMs = err?.retryAfterMs;

    // Client-side permanent failure: payload cannot be serialized.
    if (err?.aiurCode === "invalid_payload") {
      const rejectedIds = events.map((e) => ({
        eventId: e.eventId,
        code: "invalid_payload",
        message: err?.message,
      }));
      return {
        acceptedIds: [],
        rejectedIds,
        acceptedCount: 0,
        rejectedCount: rejectedIds.length,
        retryAfterMs: undefined,
        lastError: err?.message ?? "invalid_payload",
      };
    }

    // Single-event payload too large is permanent; do not retry forever.
    if (status === 413 && events.length === 1) {
      const rejectedIds = [
        {
          eventId: events[0].eventId,
          code: "too_large",
          message: err?.message,
        },
      ];
      return {
        acceptedIds: [],
        rejectedIds,
        acceptedCount: 0,
        rejectedCount: rejectedIds.length,
        retryAfterMs,
        lastError: err?.message ?? "too_large",
      };
    }

    // If payload too large, fall back to smaller batch next time.
    if (status === 413 && events.length > 1) {
      // Split-and-send best-effort
      const mid = Math.ceil(events.length / 2);
      const a = await flushBatchEvents(st, events.slice(0, mid));
      const b = await flushBatchEvents(st, events.slice(mid));
      return {
        acceptedIds: [...a.acceptedIds, ...b.acceptedIds],
        rejectedIds: [...a.rejectedIds, ...b.rejectedIds],
        acceptedCount: a.acceptedCount + b.acceptedCount,
        rejectedCount: a.rejectedCount + b.rejectedCount,
        retryAfterMs: retryAfterMs ?? a.retryAfterMs ?? b.retryAfterMs,
        lastError: err?.message ?? "batch_failed",
      };
    }

    // Permanent auth/config errors: reject all (do not retry)
    if (status === 400 || status === 401 || status === 403) {
      const codeFor400 =
        err?.aiurCode === "invalid_payload" ? "invalid_payload" : "invalid";
      const rejectedIds = events.map((e) => ({
        eventId: e.eventId,
        code: status === 400 ? codeFor400 : "unauthorized",
        message: err?.message,
      }));
      return {
        acceptedIds: [],
        rejectedIds,
        acceptedCount: 0,
        rejectedCount: rejectedIds.length,
        retryAfterMs,
        lastError: err?.message ?? "permanent_failure",
      };
    }

    return {
      acceptedIds: [],
      rejectedIds: [],
      acceptedCount: 0,
      rejectedCount: 0,
      retryAfterMs,
      lastError: err?.message ?? "retryable_failure",
    };
  }
}

function computeNextAttemptIso(attempt: number, retryAfterMs?: number): string {
  return new Date(
    Date.now() + computeNextAttemptDelayMs(attempt, retryAfterMs)
  ).toISOString();
}

function computeNextAttemptDelayMs(
  attempt: number,
  retryAfterMs?: number
): number {
  if (retryAfterMs && retryAfterMs > 0) return retryAfterMs;
  const base = 1000 * 2; // 2s
  const cap = 5 * 60 * 1000; // 5m
  const exp = Math.min(cap, base * Math.pow(2, Math.max(0, attempt - 1)));
  const jitter = 0.8 + Math.random() * 0.4;
  return Math.floor(exp * jitter);
}

/**
 * Ensure we have a persistent anonymousId for this environment.
 */
function ensureAnonymousId(localState: InternalState): string {
  if (localState.anonymousId) return localState.anonymousId;

  const generated = generateId();

  if (isBrowser() && typeof window.localStorage !== "undefined") {
    try {
      const pk = localState.config?.publicKey;
      const key = pk ? `aiur:${pk}:anonymousId` : "aiur:anonymousId";
      const legacyKey = "aiur:anonymousId";
      const existing =
        window.localStorage.getItem(key) ??
        (pk ? window.localStorage.getItem(legacyKey) : null);
      if (existing) {
        localState.anonymousId = existing;
        if (pk && !window.localStorage.getItem(key)) {
          window.localStorage.setItem(key, existing);
        }
        return existing;
      }
      window.localStorage.setItem(key, generated);
    } catch {
      // Ignore storage errors and fall back to in-memory only.
    }
  }

  localState.anonymousId = generated;
  return generated;
}

/**
 * Ensure we have a session identifier for this visit (tab/runtime).
 * Uses sessionStorage when available so that:
 *   - a tab keeps the same sessionId across route changes and reloads
 *   - a new tab gets a new sessionId
 */
function ensureSession(localState: InternalState): {
  id: string;
  startedAt: string;
} {
  if (localState.sessionId && localState.sessionStartedAt) {
    return { id: localState.sessionId, startedAt: localState.sessionStartedAt };
  }

  const nowIso = new Date().toISOString();

  if (isBrowser() && typeof window.sessionStorage !== "undefined") {
    try {
      const pk = localState.config?.publicKey;
      const keyId = pk ? `aiur:${pk}:sessionId` : "aiur:sessionId";
      const keyStartedAt = pk
        ? `aiur:${pk}:sessionStartedAt`
        : "aiur:sessionStartedAt";
      const existingId = window.sessionStorage.getItem(keyId);
      const existingStartedAt = window.sessionStorage.getItem(keyStartedAt);

      if (existingId && existingStartedAt) {
        localState.sessionId = existingId;
        localState.sessionStartedAt = existingStartedAt;
        return { id: existingId, startedAt: existingStartedAt };
      }

      const newId = generateId();
      window.sessionStorage.setItem(keyId, newId);
      window.sessionStorage.setItem(keyStartedAt, nowIso);

      localState.sessionId = newId;
      localState.sessionStartedAt = nowIso;
      return { id: newId, startedAt: nowIso };
    } catch {
      // Ignore storage errors and fall back to in-memory only.
    }
  }

  const id = generateId();
  localState.sessionId = id;
  localState.sessionStartedAt = nowIso;
  return { id, startedAt: nowIso };
}

/**
 * Generate a UUID v4 string.
 *
 * Contract: eventId and batchId MUST be UUIDs (v4). Use crypto.randomUUID
 * when available; otherwise fall back to crypto.getRandomValues; otherwise
 * fall back to Math.random (UUID-formatted, lower entropy).
 */
function generateId(): string {
  const c: any = typeof crypto !== "undefined" ? (crypto as any) : undefined;

  // Preferred: modern Web Crypto
  if (c && typeof c.randomUUID === "function") {
    return c.randomUUID();
  }

  // Next best: getRandomValues
  if (c && typeof c.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);

    // Set version to 4 (0100)
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    // Set variant to RFC 4122 (10xx)
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    return bytesToUuid(bytes);
  }

  // Last resort: Math.random (UUID-formatted, not cryptographically strong)
  const bytes = new Uint8Array(16);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytesToUuid(bytes);
}

function bytesToUuid(bytes: Uint8Array): string {
  const hex: string[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    hex.push(bytes[i].toString(16).padStart(2, "0"));
  }
  // 8-4-4-4-12
  return (
    hex.slice(0, 4).join("") +
    hex.slice(4, 6).join("") +
    "-" +
    hex.slice(6, 8).join("") +
    "-" +
    hex.slice(8, 10).join("") +
    "-" +
    hex.slice(10, 12).join("") +
    "-" +
    hex.slice(12, 16).join("") +
    hex.slice(16, 16).join("")
  );
}

/**
 * Generate or retrieve a per-page-view ID.
 */
function getPageViewId(localState: InternalState): string {
  if (!isBrowser()) return generateId();

  const w = window as Window & typeof globalThis;
  const pk = localState.config?.publicKey;
  const key = pk ? `aiur:pageView:${pk}` : "aiur:pageView";
  const currentUrl = sanitizeUrl(w.location?.href) ?? w.location?.href ?? "";

  // Use a per-page global to avoid cross-tab interference.
  const anyWindow = w as unknown as { [k: string]: unknown };
  const existing = anyWindow[key] as
    | { id?: unknown; url?: unknown }
    | string
    | undefined;

  if (
    existing &&
    typeof existing === "object" &&
    typeof existing.id === "string" &&
    typeof existing.url === "string" &&
    existing.url === currentUrl
  ) {
    return existing.id;
  }

  const id = generateId();
  anyWindow[key] = { id, url: currentUrl };
  return id;
}

/**
 * Extract UTM parameters from the URL query string.
 */
function extractUtm(params: URLSearchParams): AiurUtm {
  return {
    source: params.get("utm_source") ?? undefined,
    medium: params.get("utm_medium") ?? undefined,
    campaign: params.get("utm_campaign") ?? undefined,
    term: params.get("utm_term") ?? undefined,
    content: params.get("utm_content") ?? undefined,
    id: params.get("utm_id") ?? undefined,
    sourcePlatform: params.get("utm_source_platform") ?? undefined,
    creativeFormat: params.get("utm_creative_format") ?? undefined,
    marketingTactic: params.get("utm_marketing_tactic") ?? undefined,
  };
}

/**
 * Sanitize URL by removing query parameters and hash.
 * This prevents sensitive data leaks while preserving UTM params
 * (which are extracted separately).
 */
function sanitizeUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    return undefined;
  }
}

/**
 * Extract known click IDs from the URL query string.
 */
function extractClickIds(params: URLSearchParams): AiurClickIds {
  const knownKeys = [
    "gclid",
    "fbclid",
    "msclkid",
    "ttclid",
    "dclid",
    "li_fat_id",
  ];

  const result: Record<string, string | null> = {};

  for (const key of knownKeys) {
    if (params.has(key)) {
      result[key] = params.get(key);
    }
  }

  return result;
}

/**
 * Determine if we're running in a browser environment.
 */
function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

/**
 * Log a clear error once if client methods are used before init().
 */
function logNotInitializedOnce(): void {
  if (hasWarnedNotInitialized) return;
  hasWarnedNotInitialized = true;
  if (typeof console !== "undefined" && console.error) {
    console.error(
      "Aiur: track/identify/emit called before init(). " +
        "Call init() first or wrap your app with AiurProvider/AiurNextProvider."
    );
  }
}

/**
 * Log a clear error once if no transport is available when sending.
 */
function logNoTransportOnce(): void {
  if (hasWarnedNoTransport) return;
  hasWarnedNoTransport = true;
  if (typeof console !== "undefined" && console.error) {
    console.error(
      "Aiur: no transport is configured to send events. " +
        "Ensure init() has been called with a valid transport or endpoint."
    );
  }
}

function installBrowserFlushHooks(): void {
  // Periodic retry tick for in-memory failures and persisted due work.
  window.setInterval(() => {
    void flushInternal(state);
  }, FLUSH_TICK_MS);

  // Flush on connectivity restore.
  window.addEventListener("online", () => {
    void flushInternal(state);
  });

  // Flush when tab becomes visible or is being hidden/unloaded.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void flushInternal(state);
    }
    if (document.visibilityState === "hidden") {
      void flushInternal(state);
    }
  });

  // pagehide is the most reliable "leaving" signal for modern browsers.
  window.addEventListener("pagehide", () => {
    void flushInternal(state);
  });
}

function installBrowserConfigHooks(): void {
  // Periodic refresh so remote changes apply without redeploy.
  // Jitter to avoid thundering herds on shared release schedules.
  const jitterMs = Math.floor(Math.random() * 30_000); // up to 30s
  window.setInterval(() => {
    void refreshConfig();
  }, CONFIG_REFRESH_MS + jitterMs);

  // Refresh when tab becomes visible again.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void refreshConfig();
    }
  });
}

async function flushUntilIdle(
  st: InternalState,
  opts: { timeoutMs: number }
): Promise<void> {
  const deadline = Date.now() + Math.max(0, opts.timeoutMs);

  while (true) {
    // Wait for any inflight enqueue work to settle
    if (st.inflight > 0) {
      await waitForInflight(st, Math.max(0, deadline - Date.now()));
    }

    await flushInternal(st);

    const hasPersist = !!(st.persist && st.persist.isAvailable());
    const hasMem = st.inMemoryQueue.length > 0;

    let hasDuePersisted = false;
    if (hasPersist && st.config?.publicKey) {
      try {
        const prefix = `${st.config.publicKey}::`;
        const due = await st.persist!.getDue(
          1,
          new Date().toISOString(),
          prefix
        );
        hasDuePersisted = due.length > 0;
      } catch {
        hasDuePersisted = true;
      }
    }

    if (st.inflight === 0 && !hasMem && !hasDuePersisted) {
      return;
    }

    // If in-memory retries are scheduled for the future, do not block waiting
    // for the retry window inside a single flush() call. The caller can invoke
    // flush() again later, and browser hooks/ticks will trigger retries.
    if (
      hasMem &&
      st.memBackoffHinted &&
      st.memNextAttemptAtMs &&
      st.memNextAttemptAtMs > Date.now()
    ) {
      return;
    }

    if (Date.now() >= deadline) {
      // best-effort timeout: caller can consult diagnostics for details
      return;
    }

    // Small yield to avoid hot looping
    const nowMs = Date.now();
    const memWait =
      st.memNextAttemptAtMs && st.memNextAttemptAtMs > nowMs
        ? st.memNextAttemptAtMs - nowMs
        : 0;
    const sleepMs = Math.min(250, Math.max(50, memWait || 50));
    await new Promise((r) => setTimeout(r, sleepMs));
  }
}

function waitForInflight(st: InternalState, timeoutMs: number): Promise<void> {
  if (st.inflight === 0) return Promise.resolve();
  return new Promise((resolve) => {
    const t = timeoutMs > 0 ? setTimeout(resolve, timeoutMs) : null;
    st.enqueueWaiters.push(() => {
      if (t) clearTimeout(t);
      resolve();
    });
  });
}

async function garbageCollectPersisted(st: InternalState): Promise<void> {
  // Throttle GC to once per 6 hours per origin.
  if (!isBrowser() || !st.persist) return;
  try {
    const key = "aiur:gc:last";
    const last = window.localStorage?.getItem(key);
    const lastMs = last ? Date.parse(last) : 0;
    const nowMs = Date.now();
    const sixHours = 6 * 60 * 60 * 1000;
    if (Number.isFinite(lastMs) && nowMs - lastMs < sixHours) return;
    window.localStorage?.setItem(key, new Date().toISOString());

    const maxAgeMs =
      typeof st.config?.maxPersistAgeMs === "number"
        ? st.config!.maxPersistAgeMs!
        : MAX_PERSIST_AGE_MS;
    const cutoffIso = new Date(nowMs - maxAgeMs).toISOString();
    await st.persist.deleteOlderThan(cutoffIso);
  } catch {
    // ignore
  }
}

// (publicKey-only) Key validation is intentionally omitted in v1.
