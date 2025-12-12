/**
 * @aiur-io/next
 *
 * Next.js integration for the Aiur JavaScript/TypeScript SDK.
 *
 * This package provides a framework-aware provider that wraps the React
 * AiurProvider and adds routing awareness for Next.js applications.
 *
 * It is intended for use in both the App Router (app/) and the Pages Router
 * (_app.tsx) and forms the recommended entrypoint for integrating Aiur into
 * a Next.js project.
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

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export { AiurNextProvider } from "./provider";
export type { AiurNextProviderProps } from "./provider";
