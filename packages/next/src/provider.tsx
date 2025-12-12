'use client';

/**
 * @aiur-io/next – AiurNextProvider
 *
 * Next.js integration layer for the Aiur JavaScript/TypeScript SDK.
 *
 * This provider wraps the React-level AiurProvider and adds a dedicated
 * client-side route tracker component to observe Next.js navigation.
 *
 * It is intended for both:
 *   - App Router: usage in app/layout.tsx
 *   - Pages Router: usage in pages/_app.tsx
 *
 * Routing awareness is controlled indirectly via SdkConfig (autoCapture) and
 * can be disabled entirely from the Aiur console.
 *
 * Example (App Router):
 *
 *   // app/layout.tsx
 *   import { AiurNextProvider } from '@aiur-io/next';
 *
 *   export default function RootLayout({ children }: { children: React.ReactNode }) {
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
 * Example (Pages Router):
 *
 *   // pages/_app.tsx
 *   import type { AppProps } from 'next/app';
 *   import { AiurNextProvider } from '@aiur-io/next';
 *
 *   export default function MyApp({ Component, pageProps }: AppProps) {
 *     return (
 *       <AiurNextProvider publicKey={process.env.NEXT_PUBLIC_AIUR_PUBLIC_KEY!}>
 *         <Component {...pageProps} />
 *       </AiurNextProvider>
 *     );
 *   }
 */

import React from 'react';
import {
  AiurProvider,
  type AiurProviderProps
} from '@aiur-io/react';
import { RouteTracker } from './routing';
import type { RouteTrackingMode } from './routing';

/**
 * Props for AiurNextProvider.
 *
 * This extends the core AiurProviderProps from @aiur-io/react and does not add
 * any Next-specific fields at this time. Additional Next-specific options may
 * be introduced in the future in a backward-compatible way.
 */
export interface AiurNextProviderProps extends AiurProviderProps {
  /**
   * Route tracking mode:
   *  - "remote" (default): obey SdkConfig.autoCapture.routeChanges
   *  - "on": always track
   *  - "off": never track
   */
  routeTrackingMode?: RouteTrackingMode;
}

/**
 * AiurNextProvider
 *
 * Wraps the React AiurProvider and attaches a Next-aware RouteTracker to
 * observe route changes when autoCapture.routeChanges is enabled in SdkConfig.
 *
 * Routing behavior:
 *   - If routeChanges auto-capture is disabled, RouteTracker remains inert.
 *   - If enabled, RouteTracker may emit page.view and route.change events
 *     depending on navigation events observed via Next APIs.
 */
export function AiurNextProvider(
  props: AiurNextProviderProps
): React.ReactElement {
  const { children, routeTrackingMode, ...rest } = props;

  return (
    <AiurProvider {...rest}>
      {children}
      <RouteTracker mode={routeTrackingMode} />
    </AiurProvider>
  );
}
