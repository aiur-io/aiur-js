/**
 * @aiur-io/core – Remote SDK configuration
 *
 * This module defines helpers for retrieving the SdkConfig for a given client
 * configuration from the Aiur control plane. The configuration governs:
 *
 *   - Auto-capture enablement (clicks, forms, route changes, media)
 *   - Sampling rates
 *   - Selector-based filters (ignore, redact)
 *
 * The functions in this file are intentionally conservative and purely
 * best-effort: if a configuration cannot be fetched or parsed, callers
 * should fall back to safe defaults (all auto-capture disabled).
 *
 * NOTE:
 *   The public API surface for configuration is exposed via:
 *
 *     - refreshConfig()
 *     - getConfig()
 *
 *   from client.ts. This file provides lower-level utilities that client.ts
 *   (or other environments) may call to implement those functions.
 */

import type { AiurConfig, SdkConfig } from "./types";
import { validateSdkConfig } from "./validate";
import { resolveEventsEndpoint, resolveConfigEndpoint } from "./endpoints";

type FetchResult =
  | { ok: true; config: SdkConfig | null }
  | { ok: false; error: unknown };

/**
 * Fetch the SdkConfig for the given configuration.
 *
 * This function:
 *   - Uses the configured endpoint if provided; otherwise a default.
 *   - Sends env (if provided) as a query parameter.
 *   - Returns a typed SdkConfig when successful, or null on failure.
 *
 * No exceptions are thrown; errors are captured in the return shape.
 */
export async function fetchSdkConfig(cfg: AiurConfig): Promise<FetchResult> {
  const eventsEndpoint = resolveEventsEndpoint(cfg);
  const endpoint = resolveConfigEndpoint(eventsEndpoint);
  const url = new URL(endpoint);

  if (cfg.publicKey) {
    url.searchParams.set("publicKey", cfg.publicKey);
  }
  if (cfg.env) {
    url.searchParams.set("env", String(cfg.env));
  }

  if (typeof fetch !== "function") {
    return {
      ok: false,
      error: new Error("fetch is not available in this environment"),
    };
  }

  try {
    const res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });

    if (!res.ok) {
      return {
        ok: false,
        error: new Error(`Config fetch failed with status ${res.status}`),
      };
    }

    const json = (await res.json()) as unknown;
    const config = validateSdkConfig(json);

    return { ok: true, config };
  } catch (error) {
    return { ok: false, error };
  }
}
