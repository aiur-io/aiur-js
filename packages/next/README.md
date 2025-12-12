# @aiur-io/next

Next.js integration for the Aiur JavaScript / TypeScript SDK.

This package builds on top of `@aiur-io/react` and `@aiur-io/core` to provide
**client-side route awareness** for Next.js applications.

It is the recommended package for integrating Aiur into:

- Next.js App Router (`app/`)
- Next.js Pages Router (`pages/`)

Most Next.js applications should install the unified entrypoint instead:

```bash
pnpm add aiur-io
# or
npm install aiur-io
# or
yarn add aiur-io
# or
bun add aiur-io
```

Use `@aiur-io/next` directly when you want explicit control over the Next.js
integration layer.

---

## Installation

```bash
pnpm add @aiur-io/next
# or
npm install @aiur-io/next
# or
yarn add @aiur-io/next
# or
bun add @aiur-io/next
```

---

## What this package does (and does not do)

### Provides

- A Next-aware provider (`AiurNextProvider`)
- Client-side route tracking (`page.view`, `route.change`)
- Compatibility with both App Router and Pages Router
- Remote-controlled route auto-capture

### Does NOT provide

- Server-side instrumentation (use `@aiur-io/core`)
- React bindings beyond what `@aiur-io/react` already exposes
- Automatic data fetching or middleware hooks

This package runs **only in the browser**.

---

## Quickstart (App Router)

Wrap your application layout:

```tsx
// app/layout.tsx
import { AiurNextProvider } from "aiur-io";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html>
      <body>
        <AiurNextProvider publicKey={process.env.NEXT_PUBLIC_AIUR_PUBLIC_KEY!}>
          {children}
        </AiurNextProvider>
      </body>
    </html>
  );
}
```

Emit events anywhere in your app:

```tsx
"use client";

import { useAiur } from "aiur-io";

export default function Example() {
  const { track } = useAiur();

  return (
    <button onClick={() => track("demo.click", { source: "home" })}>
      Click me
    </button>
  );
}
```

---

## Quickstart (Pages Router)

```tsx
// pages/_app.tsx
import type { AppProps } from "next/app";
import { AiurNextProvider } from "aiur-io";

export default function MyApp({ Component, pageProps }: AppProps) {
  return (
    <AiurNextProvider publicKey={process.env.NEXT_PUBLIC_AIUR_PUBLIC_KEY!}>
      <Component {...pageProps} />
    </AiurNextProvider>
  );
}
```

---

## Route Tracking

When enabled, the SDK can automatically emit:

- `page.view` – initial page load and subsequent navigations
- `route.change` – transitions between routes

### Key properties

- Uses **sanitized URLs** (query and hash removed)
- Does not emit duplicate events for query-only changes
- Emits events only on the client

### Control modes

Route tracking is controlled by **remote SDK configuration** fetched from
the Aiur console.

You can also override behavior locally:

```tsx
<AiurNextProvider publicKey="aiur_pk_test_demo" routeTrackingMode="off">
  {children}
</AiurNextProvider>
```

Supported modes:

- `"remote"` (default) – obey remote config
- `"on"` – always track routes
- `"off"` – never track routes

---

## Configuration

`AiurNextProvider` accepts all props supported by `AiurProvider`, plus an
optional route tracking override:

```ts
type AiurNextProviderProps = {
  publicKey: string;
  endpoint?: string;
  env?: "dev" | "staging" | "prod";
  debug?: boolean;

  autoCapture?: {
    clicks?: boolean;
    forms?: boolean;
    media?: boolean;
  };

  routeTrackingMode?: "remote" | "on" | "off";

  children?: React.ReactNode;
};
```

---

## Runtime guarantees

When used in a Next.js browser environment, `@aiur-io/next` inherits all
delivery and persistence guarantees from `@aiur-io/core`, including:

- At-least-once delivery within a bounded retry window
- Stable event IDs across retries
- Offline persistence via IndexedDB
- ACK-driven deletion
- Deterministic retry and backoff behavior

All guarantees are enforced by automated contract tests.

For full semantics, see:

→ [`docs/sdk-v1.md`](../../docs/sdk-v1.md)

---

## When NOT to use this package

- Server-only environments (API routes, middleware, cron jobs)
- Non-Next.js React apps
- Worker or edge runtimes without a browser environment

In those cases, use:

- `@aiur-io/core` (framework-agnostic)
- `@aiur-io/react` (React without routing)

---

## Versioning

`@aiur-io/next` follows unified semantic versioning with all Aiur JS packages.

Breaking changes result in a major version bump.

---

## License

MIT
