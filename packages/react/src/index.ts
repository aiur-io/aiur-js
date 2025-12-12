/**
 * @aiur-io/react
 *
 * React bindings for the Aiur JavaScript/TypeScript SDK.
 *
 * This package provides:
 *   - AiurProvider: a React provider that initializes the Aiur client
 *   - useAiur: a hook exposing track(), identify(), and resolved config
 *
 * Auto-capture (clicks, forms, media, route changes) is supported when enabled
 * through the Aiur Nexus console. All auto-capture is opt-in, safe-by-default,
 * and limited to interaction metadata only.
 *
 * Example:
 *
 *   import { AiurProvider, useAiur } from '@aiur-io/react';
 *
 *   export default function App() {
 *     return (
 *       <AiurProvider publicKey="aiur_pk_test_demo">
 *         <Home />
 *       </AiurProvider>
 *     );
 *   }
 *
 *   function Home() {
 *     const { track } = useAiur();
 *     return (
 *       <button onClick={() => track('clicked_demo', { location: 'home' })}>
 *         Send Event
 *       </button>
 *     );
 *   }
 */

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export { AiurProvider } from "./provider";
export type { AiurProviderProps, AutoCaptureOptions } from "./provider";

export { useAiur } from "./context";

export { AiurAutoCapture } from "./autocapture";
export type { AiurAutoCaptureProps, AutoCaptureMode } from "./autocapture";
