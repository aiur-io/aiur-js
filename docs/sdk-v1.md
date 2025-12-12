# Aiur JS SDK v1

This document defines the v1 contract for the Aiur JavaScript/TypeScript SDK,
the production guarantees it provides, and the recommended server-side usage
pattern. It is intended to be stable and testable.

---

## 1) Frozen v1 SDK spec

### 1.1 Identification and authorization

- The SDK uses a single credential: `publicKey` (string).

- The SDK sends `publicKey` on every ingest request via header:

  - `X-Aiur-Public-Key: aiur_pk_...`

- The ingest service deduplicates events by `(publicKey, eventId)`.

### 1.2 Endpoints

Default endpoints (unless overridden by `AiurConfig.endpoint`):

- Single event: `POST https://capture.aiur.io/events`
- Batch events: `POST https://capture.aiur.io/events/batch`
- Remote SDK config: `GET  https://capture.aiur.io/sdk-config?publicKey=...`

Endpoint derivation rules:

- If `AiurConfig.endpoint` is provided, the SDK uses it for event ingest.
- The SDK derives:

  - Batch endpoint by replacing `/events` with `/events/batch`.
  - Config endpoint by using the same origin and path `/sdk-config`.

### 1.3 Client configuration

#### `AiurConfig` (v1)

Required:

- `publicKey: string` (must start with `aiur_pk_`)

Optional:

- `endpoint?: string` (URL)
- `env?: string` (free-form label; recommended `dev|staging|prod`)
- `debug?: boolean` (enables verbose logs and diagnostics)
- `transport?: AiurTransport` (custom transport)
- `getAuthToken?: () => string | { token: string; expiresAt?: number|string } | null | Promise<...>`

  - If provided, SDK attaches `event.auth.token` per event when available.
  - Token validity/verification is server-side.

Validation:

- `AiurConfig` is validated at init time (zod).
- Invalid configs disable sending.

### 1.4 Core API surface

Singleton API (browser convenience):

- `init(config: AiurConfig): void`
- `initServer(config: AiurConfig): void`
- `track(type: string, properties?: object, options?: TrackOptions): void`
- `identify(userId: string, traits?: object, options?: IdentifyOptions): void`
- `emit(event: AiurEvent): void`
- `refreshConfig(): Promise<void>`
- `getConfig(): SdkConfig | null`
- `flush(): Promise<void>`
- `getDiagnostics(): AiurDiagnostics`

Instance API (server-safe):

- `createClient(config: AiurConfig) -> { track, identify, emit, flush }`

Behavioral rules:

- If not initialized, `track/identify/emit` no-op and log one error.
- `identify()` emits a dedicated event `user.identify` with traits in properties.

### 1.5 Event schema (wire format)

#### `AiurEvent` (v1)

All emitted events MUST contain:

- `version: 1`
- `eventId: string` (UUID v4; stable across retries)
- `type: string`
- `timestamp: string` (ISO-8601 UTC)
- `source: { sdkName, sdkVersion, env? }`

Optional:

- `user: { id?, anonymousId? }`
- `context: AiurContext`
- `properties: Record<string, unknown>`
- `auth: { token?, ... }`

#### Identity + ordering fields

- Browser:

  - SDK generates `user.anonymousId` (localStorage best-effort).
  - SDK generates session context:

    - `context.session.sessionId` (sessionStorage best-effort)
    - `context.session.pageViewId` (per-page global)
    - `context.session.sequence` (monotonic in runtime)

- Server:

  - No implicit session context unless supplied by caller.

#### URL sanitization

- `context.web.url` and `context.web.referrer` are sanitized by default:

  - querystring removed
  - hash removed

- UTM and click IDs are separately captured under `context.marketing`.

### 1.6 Batch protocol

#### Request

`POST /events/batch`

Body:

- `version: 1`
- `batchId: string` (UUID v4)
- `sentAt: string` (ISO-8601 UTC)
- `events: AiurEvent[]`

Constraints (v1 recommendations):

- `events.length <= 50` (client may split larger queues)
- payload size should stay below common reverse proxy limits (512KB recommended)

#### Response (ACK)

Body:

- `version: 1`
- `receivedAt: string`
- `batchId: string` (echo)
- `accepted: string[]` (eventIds durably stored; safe to delete client-side)
- `rejected: Array<{ eventId, code, message? }>` (permanent failure; do not retry)
- `retryAfterMs?: number` (optional backoff hint)

#### HTTP status semantics

- `200`: ACK response must be returned.
- `400`: malformed/invalid request. Client treats as permanent failure for included events.
- `401/403`: unauthorized. Client treats as permanent failure (until config changes).
- `413`: payload too large. Client splits and retries.
- `429`: rate limited. Client backs off per `Retry-After` or `retryAfterMs`.
- `5xx`: transient. Client retries with backoff.

### 1.7 Retry policy (client)

Retry scheduling (v1):

- Exponential backoff with jitter.
- Base delay: 2 seconds
- Max delay: 5 minutes
- Optional server hint: `retryAfterMs` overrides computed delay.

Non-retryable (treated as rejected for the batch):

- `400`, `401`, `403` (invalid or unauthorized)

Retryable:

- `429`, `5xx`, network failures, timeouts, unknown transport failures

### 1.7.1 Retention window (browser persistence)

The SDK provides bounded durability in browsers when IndexedDB is available.

Defaults (v1):

- Max attempts: 20
- Max age: 7 days from first enqueue

Behavior:

- Events are retried with exponential backoff + jitter (and optional server
  backoff hints).
- Events that exceed max attempts or max age are dropped locally and not
  retried further.
- Drops are visible via `getDiagnostics()` counters.

### 1.8 Persistence model (browser)

When IndexedDB is available:

- Events are persisted as `StoredEvent` keyed by `eventId`.
- Flush reads up to 50 due events and sends a batch.
- On ACK:

  - delete `accepted` ids
  - delete `rejected` ids (optionally log reason)
  - reschedule non-acked events with `nextAttemptAt`

When IndexedDB is unavailable:

- In-memory queue is used (best-effort).
- Flush attempts batch first if available, else sends individually.

### 1.9 Remote configuration (`SdkConfig`)

- Remote config is fetched best-effort and cached in memory.
- `SdkConfig` is validated (zod). If invalid, it is ignored.
- `SdkConfig` controls auto-capture behavior in higher-level packages:

  - `autoCapture.clicks/forms/routeChanges/media`
  - selector filters (ignore/redact)
  - sampling rates

### 1.10 React/Next integration contracts

- `AiurProvider` initializes core and mounts `AiurAutoCapture mode="remote"` by default.
- `AiurNextProvider` mounts `RouteTracker` controlled by `SdkConfig.autoCapture.routeChanges`.
- Higher layers must not change core wire semantics; they only emit events through `track/identify`.

---

## 2) Production guarantees (concrete, testable)

This section states what the SDK guarantees and how to test it.

### 2.1 At-least-once delivery semantics

Guarantee:

- For a given event with a stable `eventId`, the SDK will attempt delivery until:

  - it receives an ACK accepting it, or
  - it receives a permanent rejection (invalid/unauthorized), or
  - the host environment is terminated before a retry can occur, or
  - the event exceeds the configured retention window (max attempts or max age).

Test:

- Simulate 503 on `/events/batch` for N attempts.
- Verify:

  - event remains in IndexedDB with increasing `attempts`
  - `nextAttemptAt` increases (backoff)
  - once server returns 200 with `accepted=[eventId]`, event is removed.

Additional test:

- Force repeated retryable failures long enough to exceed max attempts or max
  age (in a test build with small limits).
- Verify event is removed and diagnostics reflect the drop.

### 2.2 No duplicate events under retry

Guarantee:

- SDK retries reuse the same `eventId`.
- Server dedupes `(publicKey, eventId)`; duplicates are safe.

Test:

- Force client to retry the same batch (e.g., drop response).
- Verify server stores only one event for the same `eventId`.

### 2.3 Offline behavior

Guarantee:

- If IndexedDB is available, events created while offline are persisted and sent when retries resume.
- If IndexedDB is unavailable, events may be lost (best-effort only).

Test:

- In browser, block network requests to capture host.
- Emit 10 events.
- Reload page.
- Restore network.
- Verify events are eventually ACKed and removed from IndexedDB.

### 2.4 ACK-driven deletion

Guarantee:

- The SDK deletes persisted events only after explicit server acceptance.
- Rejected events are deleted and not retried.

Test:

- Server responds 200 with:

  - accepted: [a,b]
  - rejected: [{eventId:c,code:"invalid"}]

- Verify:

  - a,b removed from IndexedDB
  - c removed from IndexedDB and not retried

### 2.5 Backoff behavior

Guarantee:

- Retries follow exponential backoff with jitter, capped at 5 minutes.
- If server supplies `Retry-After` or `retryAfterMs`, SDK honors it.

Test:

- Return 429 with `Retry-After: 10`.
- Verify `nextAttemptAt` is ~10s in the future (within jitter tolerance).

### 2.6 URL sanitization guarantee

Guarantee:

- `context.web.url` and `context.web.referrer` do not include querystring or fragment.
- UTM/click ids are captured separately in `context.marketing`.

Test:

- Navigate to URL containing `?token=secret&utm_source=x`.
- Emit event.
- Verify:

  - web.url has no `token` and no querystring
  - marketing.utm.source == "x"

### 2.7 Debug and diagnostics guarantee

Guarantee:

- `getDiagnostics()` returns a consistent snapshot of:

  - queue depth
  - flush state
  - last errors/statuses
  - config load state

Test:

- Enable debug, force a failing endpoint, emit event.
- Verify diagnostics show non-empty queue and lastError populated.

### 2.8 Invalid payload handling

Guarantee:

- If an event payload cannot be serialized to JSON (e.g. BigInt, circular
  references), the SDK treats it as a permanent local failure:
  - it is not retried, and
  - a diagnostics counter is incremented.

Test:

- Emit an event with a non-serializable property.
- Verify it is rejected locally and not retried; diagnostics increments.

---

## 3) Recommended server-side usage patterns (no identity bleed)

### 3.1 Rule: do not use the singleton core on servers

On servers, always use `createClient()` per request or per logical job scope.

Reason:

- Singleton identity state (`identify`) is global and can bleed across requests.

### 3.2 Next.js (App Router) per-request pattern

Example: inside a route handler:

```ts
import { createClient } from "@aiur-io/core";

export async function POST(req: Request) {
  const aiur = createClient({
    publicKey: process.env.AIUR_PUBLIC_KEY!,
    endpoint: process.env.AIUR_INGEST_ENDPOINT, // optional
    env: process.env.NODE_ENV === "production" ? "prod" : "dev",
    debug: false,
  });

  const body = await req.json();

  // Set identity for this request scope only
  if (body.userId) {
    aiur.identify(body.userId, { plan: body.plan });
  }

  aiur.track("purchase.completed", {
    orderId: body.orderId,
    value: body.value,
    currency: body.currency,
  });

  // Ensure delivery attempt before returning if desired
  await aiur.flush();

  return new Response(JSON.stringify({ ok: true }), { status: 200 });
}
```

Notes:

- Use `flush()` if you want best-effort delivery before the request completes.
- For high-throughput servers, you can omit flush and rely on the transport behavior,
  but then you should implement your own batching at the application layer.

### 3.3 Node worker / cron job pattern

```ts
import { createClient } from "@aiur-io/core";

async function runJob() {
  const aiur = createClient({
    publicKey: process.env.AIUR_PUBLIC_KEY!,
    env: "prod",
  });

  aiur.track("job.started", { name: "daily_reconcile" });
  // ...do work...
  aiur.track("job.completed", { name: "daily_reconcile" });

  await aiur.flush();
}

runJob().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

### 3.4 Server identity guidance

- Prefer passing `userId` as an option to `track()` for server events that are
  strictly per-request and do not need session semantics.
- Use `identify()` only on instance clients, never on the singleton.
- If you need strong verification, provide `getAuthToken()` and attach tokens
  per request scope.

---

## Appendix: “definition of done” checklist

To call the SDK v1 production-ready:

- PublicKey-only contract is documented and examples compile.
- Batch endpoint is implemented server-side with ACK semantics.
- Server dedupe exists for (publicKey,eventId).
- Browser persistence is enabled where IndexedDB is available.
- SDK exposes `flush()` and `getDiagnostics()`.
- README includes this document’s guarantees and server usage section.
