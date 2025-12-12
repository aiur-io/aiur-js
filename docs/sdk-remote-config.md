# Aiur SDK Remote Configuration (v1)

Every Aiur Nexus exposes a **server-defined SDK configuration** that is fetched
by client SDKs at runtime.

Remote configuration allows Aiur to change SDK behavior **without requiring
application redeploys**, while keeping all sensitive logic server-side.

---

## Overview

Remote SDK configuration enables:

- Enabling or disabling auto-capture categories
- Applying centralized sampling rules
- Applying selector-based ignore and redaction filters
- Coordinating behavior across many deployed clients

Configuration is **tenant-controlled**, validated client-side, and safe by
default.

---

## `SdkConfig` Schema (v1)

```ts
export type SdkConfig = {
  version: 1;

  autoCapture?: {
    clicks?: boolean;
    forms?: boolean;
    routeChanges?: boolean;
    media?: boolean;
  };

  filters?: {
    ignoreSelectors?: string[];
    redactSelectors?: string[];
  };

  sampling?: {
    clicks?: { enabled: boolean; rate: number };
    forms?: { enabled: boolean; rate: number };
    routeChanges?: { enabled: boolean; rate: number };
    media?: { enabled: boolean; rate: number };
  };

  [key: string]: unknown;
};
```

All fields are optional except `version`.

Unknown fields are ignored safely.

---

## Fetching and lifecycle

SDK behavior:

- Initial fetch on client initialization
- Periodic background refresh (throttled)
- Refresh when a browser tab becomes visible
- Cached in memory only (never persisted)

If the SDK cannot fetch config (offline, server error, invalid payload):

- The previous config remains in effect, or
- If no prior config exists, the SDK operates in **track-only mode**

No errors are thrown to application code.

---

## Validation and safety

- Remote config is validated client-side
- Invalid or malformed configs are ignored
- Auto-capture defaults to **off** when config is missing or invalid

The SDK will never enable new behavior unless explicitly allowed by config.

---

## Privacy boundary

The remote configuration system **cannot**:

- Inject executable code
- Access application state
- Capture sensitive values
- Override local event payloads

Specifically:

- No form field values are ever captured
- URLs are sanitized (query + fragment removed)
- Authentication and trust signals are carried only via `event.auth`, not config

Remote config controls _behavior toggles_, not data exfiltration.

---

## Console control

The Aiur console is the sole authority for:

- Auto-capture enablement
- Sampling rates
- Selector filters

Changes apply to all connected clients automatically.

---

## Stability guarantees

- `SdkConfig.version: 1` is stable
- Fields may be added but not removed
- Existing clients remain forward-compatible

---

For full delivery semantics and retry behavior, see:

→ [`docs/sdk-v1.md`](sdk-v1.md)
