# Aiur Core JavaScript SDK — Public Specification (v1)

`@aiur-io/core` defines the **canonical event protocol**, **client lifecycle**,
and **delivery guarantees** for all Aiur JavaScript runtimes.

This document describes the stable public surface enforced by automated
contract tests.

---

## Identification (v1)

Aiur JavaScript SDKs use a **publicKey-only** model.

- Clients authenticate using `X-Aiur-Public-Key: aiur_pk_...`
- There is no client-side `nexusId`
- Tenant resolution occurs server-side

---

## Event Model (v1)

All events emitted to Aiur follow this wire format:

```ts
export type AiurEvent = {
  version: 1;
  eventId: string; // UUID v4
  type: string;
  timestamp: string; // ISO-8601 UTC

  user?: {
    id?: string;
    anonymousId?: string;
  };

  context?: Record<string, unknown>;
  properties?: Record<string, unknown>;

  source: {
    sdkName: string;
    sdkVersion: string;
    env?: string;
  };

  auth?: {
    token?: string;
    [key: string]: unknown;
  };
};
```

Required fields:

- `version`
- `eventId`
- `type`
- `timestamp`
- `source`

All other fields are optional and forward-compatible.

---

## Canonical Context Envelope

The SDK may attach structured context under `event.context`.

Common sections include:

- `web` (URL, path, referrer, title)
- `marketing` (UTMs, click IDs)
- `device` (UA, screen, viewport)
- `session` (sessionId, pageViewId, sequence)
- `network` (server-side only)
- `experiment` (variants)

Unknown fields are ignored safely.

---

## Core API (stable)

### `init(config: AiurConfig)`

Initializes the singleton client (browser / simple usage).

### `createClient(config: AiurConfig)`

Creates an isolated client instance.

Required for:

- Node servers
- Workers
- Concurrent request handling

### `track(type, properties?, options?)`

Emits a structured event.

### `identify(userId, traits?, options?)`

Associates a stable user identity and emits `user.identify`.

### `emit(event)`

Sends a fully constructed event object.

### `flush()`

Attempts immediate delivery of queued events.

---

## Batch and ACK semantics

- Events are batched where possible
- Server responds with explicit ACKs
- Events are deleted **only after acceptance**
- Server deduplicates by `(publicKey, eventId)`

---

## Delivery guarantees (v1)

The SDK guarantees:

- At-least-once delivery within a bounded retry window
- Deterministic retries with exponential backoff
- Stable event IDs across retries
- Offline persistence in browsers (IndexedDB)
- Bounded durability (events dropped after age/attempt limits)
- Safe handling of invalid payloads (dropped locally)

All guarantees are enforced by automated contract tests.

---

For full retry, persistence, and server usage patterns, see:

→ [`docs/sdk-v1.md`](sdk-v1.md)
