"use client";

/**
 * @aiur-io/react – context
 *
 * React context and hook for accessing the Aiur client within a component tree.
 *
 * This layer exposes:
 *   - AiurContextProvider: internal provider used by AiurProvider
 *   - useAiur: public hook that returns track(), identify(), and config
 *
 * The shape returned by useAiur is stable and matches the public SDK spec:
 *
 *   const { track, identify, config } = useAiur();
 *   // config.sdk   -> SdkConfig | null  (remote Nexus config, if available)
 *   // config.client-> AiurConfig | null (client init config, if set)
 */

import React, { createContext, useContext } from "react";
import type { AiurConfig, SdkConfig } from "@aiur-io/core";
import { track, identify } from "@aiur-io/core";

/**
 * Shape of the value stored in React context.
 */
export type AiurReactContextValue = {
  track: typeof track;
  identify: typeof identify;
  config: {
    sdk: SdkConfig | null;
    client: AiurConfig | null;
  };
};

const defaultContext: AiurReactContextValue = {
  track,
  identify,
  config: {
    sdk: null,
    client: null,
  },
};

const AiurReactContext = createContext<AiurReactContextValue>(defaultContext);

/**
 * Internal provider used by AiurProvider.
 */
export const AiurContextProvider = AiurReactContext.Provider;

/**
 * Public hook for accessing Aiur client functions and configuration.
 *
 * Example:
 *
 *   const { track, identify, config } = useAiur();
 *   track('event.type', { key: 'value' });
 */
export function useAiur(): AiurReactContextValue {
  return useContext(AiurReactContext);
}
