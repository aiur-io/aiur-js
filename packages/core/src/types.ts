/**
 * @aiur-io/core – Types
 *
 * Canonical event model, context envelope, configuration, and public
 * options used by the Aiur JavaScript/TypeScript SDK.
 *
 * These types are the long-term stable contract for all Aiur JS runtimes.
 */

/**
 * Stable user/identity information associated with an event.
 */
export type AiurUser = {
  /**
   * Stable user identifier when known (e.g. customer ID).
   */
  id?: string;

  /**
   * Client-generated persistent ID for anonymous users.
   */
  anonymousId?: string;
};

/**
 * SDK source metadata.
 */
export type AiurSource = {
  /**
   * Identifier for the emitting SDK implementation, e.g. "aiur-js-core".
   */
  sdkName: string;

  /**
   * Semantic version of the SDK implementation.
   */
  sdkVersion: string;

  /**
   * Environment label, e.g. "dev", "prod", "staging".
   */
  env?: string;
};

/**
 * Optional authentication envelope.
 *
 * The browser SDK only forwards this value; it does not verify or generate it.
 * The Aiur runtime is responsible for validation and interpretation.
 */
export type AiurAuth = {
  /**
   * Optional short-lived token issued by the tenant backend.
   * When present, it MAY be used by the Aiur runtime to treat the event
   * as eligible for stronger verification or "trusted" pipelines.
   */
  token?: string;

  /**
   * Forward-compatible space for future auth fields (e.g. keyId, method).
   */
  [key: string]: unknown;
};

/**
 * Browser-facing ingest token. Safe to expose in client-side environments.
 * Prefix examples:
 *   - aiur_pk_live_...
 *   - aiur_pk_test_...
 */
export type AiurPublicKey = string;

/**
 * Result shape for getAuthToken().
 *
 * Callers may return:
 *   - a bare string token, or
 *   - an object with an explicit expiry hint.
 */
export type AuthTokenResult =
  | string
  | {
      token: string;
      /**
       * Optional expiry hint. If provided, the SDK will avoid reusing the
       * token after this time. May be a UTC ISO string or epoch millis.
       */
      expiresAt?: string | number;
    }
  | null;

/**
 * Marketing UTM parameters.
 */
export type AiurUtm = {
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
  id?: string;
  sourcePlatform?: string;
  creativeFormat?: string;
  marketingTactic?: string;
};

/**
 * Marketing click IDs from various platforms.
 */
export type AiurClickIds = {
  gclid?: string | null;
  fbclid?: string | null;
  msclkid?: string | null;
  ttclid?: string | null;
  dclid?: string | null;
  li_fat_id?: string | null;
  // Future click IDs are allowed; keys are platform-specific identifiers.
  [key: string]: string | null | undefined;
};

/**
 * Canonical context envelope attached to events from web/JS environments.
 *
 * This structure is intentionally flexible and non-breaking. Fields may be
 * added over time without removing or retyping existing fields.
 */
export type AiurContext = {
  web?: {
    url?: string;
    path?: string;
    referrer?: string | null;
    title?: string | null;
  };

  marketing?: {
    utm?: AiurUtm;
    clickIds?: AiurClickIds;
  };

  device?: {
    userAgent?: string;
    browser?: string;
    browserVersion?: string;
    os?: string;
    osVersion?: string;
    deviceType?: "mobile" | "desktop" | "tablet" | "other";
    screen?: {
      width?: number;
      height?: number;
    };
    viewport?: {
      width?: number;
      height?: number;
    };
    language?: string;
    timezoneOffsetMinutes?: number;
    /**
     * Optional fingerprint identifier, if provided by the host app or a
     * future SDK extension. Not generated automatically by the core SDK.
     */
    fingerprintId?: string;
  };

  session?: {
    /**
     * Short-lived visit identifier (per tab/runtime).
     * Separate from user.anonymousId, which is stable across visits.
     */
    sessionId?: string;
    /**
     * Unique per page view within the session.
     */
    pageViewId?: string;
    /**
     * Incrementing sequence number for events in this client runtime.
     */
    sequence?: number;
    /**
     * ISO-8601 UTC timestamp when the session started.
     */
    startedAt?: string;
  };

  network?: {
    /**
     * Server-side enrichment only; never sourced directly from the browser.
     */
    ip?: string;
  };

  experiment?: {
    // experimentName -> variant
    [experimentName: string]: string | number | boolean | null;
  };

  /**
   * Forward-compatible extensions.
   */
  [key: string]: unknown;
};

/**
 * Canonical event structure emitted to Aiur.
 */
export type AiurEvent = {
  /**
   * Wire protocol version. v1 = 1.
   */
  version: 1;

  /**
   * Globally unique, client-generated id (UUID v4). Stable across retries.
   */
  eventId: string;

  /**
   * Event type, e.g. "ui.click", "page.view", "lead.created".
   */
  type: string;

  /**
   * ISO-8601 UTC timestamp.
   */
  timestamp: string;

  user?: AiurUser;

  /**
   * Canonical enriched metadata (web, marketing, device, session, etc.).
   */
  context?: AiurContext;

  /**
   * Domain-specific payload attached to this event.
   */
  properties?: Record<string, unknown>;

  /**
   * SDK source metadata.
   */
  source?: AiurSource;

  /**
   * Optional authentication envelope (for server-assisted verification).
   */
  auth?: AiurAuth;
};

/**
 * Transport abstraction for sending events from this runtime.
 */
export type AiurTransport = {
  send(event: AiurEvent): Promise<void>;
  sendBatch?(
    events: AiurEvent[],
    meta: { batchId: string; sentAt: string }
  ): Promise<{
    accepted: string[];
    rejected: Array<{ eventId: string; code: string; message?: string }>;
    retryAfterMs?: number;
  }>;
  flush?(): Promise<void>;
};

/**
 * Client configuration passed to init()/initServer().
 */
export type AiurConfig = {
  /**
   * Browser-safe public ingest key.
   */
  publicKey: AiurPublicKey;

  endpoint?: string; // default: Aiur capture endpoint
  env?: string; // "dev" | "prod" | "staging"

  /**
   * Optional custom transport implementation. When omitted, the SDK uses
   * a default browser-oriented transport based on fetch().
   */
  transport?: AiurTransport;

  /**
   * Optional hook for providing a short-lived signed token from the host app.
   * The SDK MAY forward this token in event.auth.token; the Aiur runtime
   * is responsible for verification.
   */
  getAuthToken?: () => AuthTokenResult | Promise<AuthTokenResult>;

  /**
   * Enable debug logging and diagnostics.
   */
  debug?: boolean;

  /**
   * Forward-compatible space for future configuration fields.
   */
  [key: string]: unknown;

  /**
   * Browser persistence retention window controls (v1).
   *
   * Defaults are applied when omitted.
   * These are intentionally "soft knobs" for testing and ops tuning.
   */
  maxPersistAttempts?: number;
  maxPersistAgeMs?: number;
};

/**
 * Options for track() calls.
 */
export type TrackOptions = {
  timestamp?: string;
  userId?: string;
  anonymousId?: string;
  contextOverrides?: Record<string, unknown>;

  /**
   * Optional per-call token override. If provided, this value takes
   * precedence over any token sourced from getAuthToken().
   */
  tokenOverride?: string;
};

/**
 * Options for identify() calls.
 */
export type IdentifyOptions = {
  anonymousId?: string;
};

/**
 * Remote SDK configuration per client (typically per public key), fetched
 * from the Aiur control plane.
 */
export type SdkConfig = {
  version: 1;

  autoCapture: {
    clicks?: boolean;
    forms?: boolean;
    routeChanges?: boolean;
    media?: boolean;
  };

  filters?: {
    /**
     * CSS selectors for elements to skip entirely.
     */
    ignoreSelectors?: string[];
    /**
     * CSS selectors for elements whose content should be redacted/masked.
     */
    redactSelectors?: string[];
  };

  sampling?: {
    clicks?: {
      enabled: boolean;
      rate: number; // 0..1
    };
    forms?: {
      enabled: boolean;
      rate: number;
    };
    routeChanges?: {
      enabled: boolean;
      rate: number;
    };
    media?: {
      enabled: boolean;
      rate: number;
    };
  };

  /**
   * Forward-compatible space for future configuration sections.
   */
  [key: string]: unknown;
};

/**
 * Batch request format (v1).
 */
export type AiurBatchRequestV1 = {
  version: 1;
  batchId: string;
  sentAt: string;
  events: AiurEvent[];
};

/**
 * Batch response format (v1).
 */
export type AiurBatchResponseV1 = {
  version: 1;
  receivedAt: string;
  batchId: string;
  accepted: string[];
  rejected: Array<{ eventId: string; code: string; message?: string }>;
  retryAfterMs?: number;
};

/**
 * Runtime diagnostics for debugging and monitoring.
 */
export type AiurDiagnostics = {
  initialized: boolean;
  publicKeyPresent: boolean;
  endpoint: string;
  configEndpoint: string;

  queue: {
    inMemoryDepth: number;
    persistedDepth?: number;
    flushing: boolean;
    lastFlushAt?: string;
  };

  delivery: {
    lastError?: string;
    lastHttpStatus?: number;
    /**
     * Count of events dropped locally due to non-serializable payloads.
     */
    droppedInvalidPayload?: number;
    /**
     * Count of persisted events dropped due to exceeding max attempts.
     */
    droppedPersistMaxAttempts?: number;
    /**
     * Count of persisted events dropped due to exceeding max age.
     */
    droppedPersistMaxAge?: number;
    lastAckAt?: string;
    acceptedLast?: number;
    rejectedLast?: number;
  };

  sdkConfig: {
    loaded: boolean;
    version?: number;
    lastFetchedAt?: string;
  };
};
