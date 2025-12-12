/**
 * @aiur-io/core – Transport
 *
 * HTTP transport utilities for sending events from the Aiur JS SDK to
 * the capture endpoint. This module is intentionally minimal and
 * framework-agnostic, and can be reused by browser, Node, and edge
 * runtimes with appropriate polyfills.
 *
 * The client currently implements its own direct send logic; these
 * helpers are provided as the canonical transport interface for future
 * refactors and runtime integrations.
 */

import type {
  AiurBatchRequestV1,
  AiurBatchResponseV1,
  AiurEvent,
  AiurConfig,
  AiurTransport,
} from "./types";
import { resolveBatchEndpoint } from "./endpoints";

/**
 * Basic transport configuration.
 */
export type TransportConfig = {
  /**
   * Fully-qualified capture endpoint URL.
   */
  endpoint: string;

  /**
   * Optional additional headers to include with each request.
   */
  headers?: Record<string, string>;
};

let hasWarnedMissingFetch = false;

/**
 * Send a single event to the capture endpoint using fetch, if available.
 *
 * This helper:
 *   - Uses POST with a JSON body.
 *   - Applies any configured headers.
 *   - Throws on failure to allow queue retry logic.
 *   - Does NOT use keepalive by default (keepalive is reserved for unload-only paths).
 *
 * Errors are caught by the queue flush mechanism for retry.
 */
export async function sendSingleEvent(
  config: TransportConfig,
  event: AiurEvent
): Promise<void> {
  if (typeof fetch !== "function") {
    // Environment without fetch: log once and drop.
    if (
      !hasWarnedMissingFetch &&
      typeof console !== "undefined" &&
      console.error
    ) {
      hasWarnedMissingFetch = true;
      console.error(
        "Aiur: fetch is not available in this environment. " +
          "Provide a custom transport via AiurConfig.transport or a fetch polyfill."
      );
    }
    throw new Error("fetch is not available");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(config.headers ?? {}),
  };

  const res = await fetch(config.endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(event),
    keepalive: false,
  });

  const retryAfter = res.headers.get("Retry-After");
  const retryAfterMs =
    retryAfter && !Number.isNaN(Number(retryAfter))
      ? Number(retryAfter) * 1000
      : undefined;

  if (!res.ok) {
    const err: any = new Error(`Ingest failed: ${res.status}`);
    err.status = res.status;
    err.retryAfterMs = retryAfterMs;
    throw err;
  }
}

/**
 * Send a batch of events to the batch endpoint.
 */
export async function sendBatchEvents(
  config: TransportConfig,
  batchEndpoint: string,
  req: AiurBatchRequestV1
): Promise<AiurBatchResponseV1> {
  if (typeof fetch !== "function") {
    throw new Error("fetch is not available");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(config.headers ?? {}),
  };

  const res = await fetch(batchEndpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(req),
    keepalive: false,
  });

  const retryAfter = res.headers.get("Retry-After");
  const retryAfterMs =
    retryAfter && !Number.isNaN(Number(retryAfter))
      ? Number(retryAfter) * 1000
      : undefined;

  if (!res.ok) {
    const err: any = new Error(`Batch ingest failed: ${res.status}`);
    err.status = res.status;
    err.retryAfterMs = retryAfterMs;
    throw err;
  }

  const json = (await res.json()) as AiurBatchResponseV1;
  return {
    version: 1,
    receivedAt: json.receivedAt,
    batchId: json.batchId,
    accepted: Array.isArray(json.accepted) ? json.accepted : [],
    rejected: Array.isArray(json.rejected) ? json.rejected : [],
    retryAfterMs: json.retryAfterMs ?? retryAfterMs,
  };
}

/**
 * Default browser-oriented transport using fetch() and the configured endpoint.
 * Automatically applies the publicKey (if provided) as an X-Aiur-Public-Key header.
 */
export function createBrowserTransport(
  cfg: AiurConfig,
  endpoint: string
): AiurTransport {
  const baseHeaders: Record<string, string> = {};
  baseHeaders["X-Aiur-Public-Key"] = cfg.publicKey;

  const batchEndpoint = resolveBatchEndpoint(endpoint);

  return {
    async send(event: AiurEvent): Promise<void> {
      await sendSingleEvent(
        {
          endpoint,
          headers: baseHeaders,
        },
        event
      );
    },

    async sendBatch(events, meta) {
      const req: AiurBatchRequestV1 = {
        version: 1,
        batchId: meta.batchId,
        sentAt: meta.sentAt,
        events,
      };
      const resp = await sendBatchEvents(
        { endpoint, headers: baseHeaders },
        batchEndpoint,
        req
      );
      return {
        accepted: resp.accepted,
        rejected: resp.rejected,
        retryAfterMs: resp.retryAfterMs,
      };
    },
  };
}

/**
 * Default server-oriented transport. Intended for Node/Edge/server runtimes.
 * Applies the publicKey as an X-Aiur-Public-Key header.
 */
export function createServerTransport(
  cfg: AiurConfig,
  endpoint: string
): AiurTransport {
  const baseHeaders: Record<string, string> = {};
  baseHeaders["X-Aiur-Public-Key"] = cfg.publicKey;

  const batchEndpoint = resolveBatchEndpoint(endpoint);

  return {
    async send(event: AiurEvent): Promise<void> {
      await sendSingleEvent(
        {
          endpoint,
          headers: baseHeaders,
        },
        event
      );
    },

    async sendBatch(events, meta) {
      const req: AiurBatchRequestV1 = {
        version: 1,
        batchId: meta.batchId,
        sentAt: meta.sentAt,
        events,
      };
      const resp = await sendBatchEvents(
        { endpoint, headers: baseHeaders },
        batchEndpoint,
        req
      );
      return {
        accepted: resp.accepted,
        rejected: resp.rejected,
        retryAfterMs: resp.retryAfterMs,
      };
    },
  };
}
