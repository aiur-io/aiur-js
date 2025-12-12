/**
 * @aiur-io/core
 *
 * Core JavaScript/TypeScript client for the Aiur platform.
 *
 * This package defines the framework-agnostic API surface for:
 *   - Event emission (track, emit)
 *   - User identity (identify)
 *   - SDK initialization (init)
 *   - Remote configuration (refreshConfig, getConfig)
 *   - Canonical event and context schemas (AiurEvent, AiurConfig, AiurContext)
 *
 * All higher-level SDKs—React, Next.js, Node/Edge runtimes—build on top of this contract.
 *
 * Example:
 *
 *   import { init, track, identify } from '@aiur-io/core';
 *
 *   init({ publicKey: 'aiur_pk_test_1234' });
 *
 *   track('ui.click', {
 *     element: 'button',
 *     location: 'homepage'
 *   });
 *
 *   identify('user_123', { plan: 'pro' });
 *
 * The core SDK automatically enriches events with:
 *   - Web context (URL, path, referrer, title)
 *   - Marketing data (UTM params, click IDs)
 *   - Device metadata (UA, OS, browser, screen size)
 *   - Session + pageView identifiers
 *   - Experiment flags
 *
 * All auto-enrichment is safe-by-default and excludes sensitive values.
 */

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

// Client methods
export {
  init,
  initServer,
  createClient,
  track,
  identify,
  emit,
  refreshConfig,
  getConfig,
  flush,
  getDiagnostics,
} from "./client";

// Types
export type {
  AiurConfig,
  AiurEvent,
  AiurUser,
  AiurSource,
  AiurAuth,
  AiurTransport,
  AiurPublicKey,
  AuthTokenResult,
  AiurContext,
  TrackOptions,
  IdentifyOptions,
  SdkConfig,
  AiurBatchRequestV1,
  AiurBatchResponseV1,
  AiurDiagnostics,
} from "./types";
