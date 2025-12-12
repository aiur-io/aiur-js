/**
 * aiur-io
 *
 * Public meta entrypoint for the Aiur JavaScript/TypeScript SDKs.
 *
 * This package is the recommended import path for most applications.
 * It re-exports the stable public APIs from:
 *
 *   - @aiur-io/core   – low-level client, event model, config
 *   - @aiur-io/react  – React provider and hook
 *   - @aiur-io/next   – Next.js provider
 *
 * Example (Next.js):
 *
 *   import { AiurNextProvider, useAiur } from 'aiur-io';
 *
 *   export default function RootLayout({ children }) {
 *     return (
 *       <html>
 *         <body>
 *           <AiurNextProvider publicKey={process.env.NEXT_PUBLIC_AIUR_PUBLIC_KEY!}>
 *             {children}
 *           </AiurNextProvider>
 *         </body>
 *       </html>
 *     );
 *   }
 *
 *   function ExampleButton() {
 *     const { track } = useAiur();
 *     return (
 *       <button onClick={() => track('demo_click', { at: 'home' })}>
 *         Send event
 *       </button>
 *     );
 *   }
 */

// ---------------------------------------------------------------------------
// Core: event model, client, and SDK config
// ---------------------------------------------------------------------------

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
} from "@aiur-io/core";

export type {
  AiurEvent,
  AiurConfig,
  AiurUser,
  AiurSource,
  AiurAuth,
  AiurTransport,
  AiurPublicKey,
  AuthTokenResult,
  SdkConfig,
  AiurBatchRequestV1,
  AiurBatchResponseV1,
  AiurDiagnostics,
} from "@aiur-io/core";

// ---------------------------------------------------------------------------
// React: provider and hook
// ---------------------------------------------------------------------------

export { AiurProvider, useAiur, AiurAutoCapture } from "@aiur-io/react";

export type {
  AiurProviderProps,
  AutoCaptureOptions,
  AiurAutoCaptureProps,
  AutoCaptureMode,
} from "@aiur-io/react";

// ---------------------------------------------------------------------------
// Next.js: framework integration
// ---------------------------------------------------------------------------

export { AiurNextProvider } from "@aiur-io/next";

export type { AiurNextProviderProps } from "@aiur-io/next";
