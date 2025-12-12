'use client';

/**
 * @aiur-io/react – AiurProvider
 *
 * React bindings for the Aiur JavaScript/TypeScript SDK.
 *
 * AiurProvider is the top-level component you place near the root of your
 * React tree. It:
 *
 *   - Initializes the core Aiur client (init)
 *   - Optionally refreshes remote SdkConfig
 *   - Exposes track(), identify(), and resolved config via React context
 *
 * Auto-capture (clicks, forms, route changes, media) is controlled remotely
 * via SdkConfig and may be implemented by additional components (e.g.
 * autocapture wiring) layered under this provider.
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

import React, { useEffect, useMemo, useState } from 'react';
import {
  init,
  track,
  identify,
  refreshConfig,
  getConfig,
  type AiurConfig,
  type SdkConfig
} from '@aiur-io/core';
import { AiurContextProvider } from './context';
import { AiurAutoCapture } from "./autocapture";

/**
 * Local auto-capture options.
 *
 * These are hints that can be used by future auto-capture wiring. The
 * canonical source of truth for auto-capture remains SdkConfig as
 * fetched via refreshConfig()/getConfig().
 */
export type AutoCaptureOptions = {
  clicks?: boolean;
  forms?: boolean;
  routeChanges?: boolean;
  media?: boolean;
};

/**
 * Props for AiurProvider.
 *
 * Extends AiurConfig with:
 *   - autoCapture: per-app hints (optional)
 *   - children: React tree
 */
export interface AiurProviderProps extends AiurConfig {
  autoCapture?: AutoCaptureOptions;
  children?: React.ReactNode;
}

/**
 * AiurProvider
 *
 * Initializes the Aiur client and exposes track(), identify(), and resolved
 * configuration via React context.
 *
 * The provider is resilient:
 *   - Multiple mounts with different configs simply re-init the client.
 *   - If SdkConfig cannot be fetched, sdkConfig remains null and the SDK
 *     operates in "track-only" mode.
 */
export function AiurProvider(
  props: AiurProviderProps
): React.ReactElement {
  const { children, autoCapture, ...config } = props;

  const [clientConfig, setClientConfig] = useState<AiurConfig | null>(null);
  const [sdkConfig, setSdkConfig] = useState<SdkConfig | null>(null);

  // Stabilize config object identity to avoid re-init loops.
  const stableConfig = useMemo(() => config, [
    config.publicKey,
    config.endpoint,
    config.env,
    config.transport,
    config.debug,
    config.getAuthToken,
  ]);

  const stableAutoCapture = useMemo(() => autoCapture, [
    autoCapture?.clicks,
    autoCapture?.forms,
    autoCapture?.routeChanges,
    autoCapture?.media,
  ]);

  useEffect(() => {
    // Initialize core client with the provided configuration.
    init(stableConfig);
    setClientConfig(stableConfig);

    // Best-effort config refresh; safe to ignore failures.
    void (async () => {
      try {
        await refreshConfig();
        const cfg = getConfig();
        setSdkConfig(cfg);
      } catch {
        // Leave sdkConfig as-is (likely null); auto-capture remains off.
      }
    })();
  }, [stableConfig]);

  const contextValue = useMemo(
    () => ({
      track,
      identify,
      config: {
        sdk: sdkConfig,
        client: stableConfig
      }
    }),
    [sdkConfig, stableConfig]
  );

  return (
    <AiurContextProvider value={contextValue}>
      {children}
      {/* Default wiring: remote console controls auto-capture */}
      <AiurAutoCapture mode="remote" overrides={stableAutoCapture} />
    </AiurContextProvider>
  );
}
