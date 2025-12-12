# Aiur JavaScript / TypeScript SDK

The official JavaScript and TypeScript SDKs for **Aiur**.

This repository contains the client libraries used to send verified events from
browser and server environments into an **Aiur Nexus**.

The SDK uses a single browser-safe credential: `publicKey`.

---

## Packages

Most applications should install the unified entrypoint:

- **`aiur-io`** – recommended meta package

Advanced usage can import individual packages directly:

- **`@aiur-io/core`** – framework-agnostic client and event protocol
- **`@aiur-io/react`** – React provider and hooks
- **`@aiur-io/next`** – Next.js integration with route awareness

All packages are built and versioned from this repository.

---

## Installation

### Recommended (meta package)

```bash
pnpm add aiur-io
# or
npm install aiur-io
# or
yarn add aiur-io
# or
bun add aiur-io
```

### Granular packages

```bash
pnpm add @aiur-io/core
pnpm add @aiur-io/react
pnpm add @aiur-io/next
```

(Equivalent `npm`, `yarn`, and `bun` commands also work.)

---

## Overview

Aiur is an **event-verified operations platform**.

These SDKs provide a consistent way to emit structured events from:

- browsers
- servers
- workers
- edge runtimes

Once events reach your Nexus, they can be verified, coordinated, and acted on
with correctness guarantees.

A minimal integration takes three steps:

1. Install `aiur-io`
2. Initialize the SDK or wrap your app with a provider
3. Start emitting events (`track`, `identify`)

---

## Quickstart (Next.js App Router)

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

Emit an event:

```tsx
"use client";

import { useAiur } from "aiur-io";

export default function Page() {
  const { track } = useAiur();

  return (
    <button onClick={() => track("demo.click", { location: "homepage" })}>
      Send test event
    </button>
  );
}
```

---

## Quickstart (React)

```tsx
import { AiurProvider, useAiur } from "aiur-io";

export default function App() {
  return (
    <AiurProvider publicKey="aiur_pk_test_demo">
      <Home />
    </AiurProvider>
  );
}

function Home() {
  const { track } = useAiur();

  return (
    <button onClick={() => track("clicked", { at: "home" })}>Click me</button>
  );
}
```

---

## Core API (framework-agnostic)

```ts
import { init, track, identify } from "@aiur-io/core";

init({
  publicKey: "aiur_pk_test_demo",
  endpoint: "https://capture.aiur.io/events", // optional
});

track("ui.click", {
  path: "/checkout",
  element: "button",
});

identify("user_123", { plan: "pro" });
```

### Server usage

On servers, prefer isolated clients:

```ts
import { createClient } from "@aiur-io/core";

const aiur = createClient({
  publicKey: process.env.AIUR_PUBLIC_KEY!,
});

aiur.track("purchase.completed", { orderId: "ord_123" });
await aiur.flush();
```

This avoids identity bleed across requests.

---

## Event Model (v1)

All events sent to Aiur follow a stable wire format:

```ts
type AiurEvent = {
  version: 1;
  eventId: string; // UUID v4
  type: string;
  timestamp: string; // ISO-8601 UTC

  user?: {
    id?: string;
    anonymousId?: string;
  };

  context?: Record<string, unknown>;
  properties?: Record<string, unknown>;

  source: {
    sdkName: string;
    sdkVersion: string;
    env?: string;
  };
};
```

The schema is forward-compatible across browser, Node, Edge, and worker runtimes.

---

## Auto-Capture

When enabled in the Aiur console, the SDK can automatically emit:

- Page views
- Route changes
- Click interactions
- Form submissions
- Media interactions

Auto-capture is **off by default**.

Categories are enabled remotely from the Aiur console. Configuration is fetched
periodically, so changes apply without redeploying.

---

## SDK Guarantees (v1)

The SDK provides concrete, tested guarantees:

- **At-least-once delivery** within a bounded retry window
- **Deterministic retries** with stable event IDs
- **Offline persistence** in browsers via IndexedDB
- **ACK-driven deletion** (events are removed only after acceptance)
- **Bounded durability** (events are dropped after configured age/attempt limits)
- **Safe URL handling** (query and fragment stripped; marketing data captured separately)

These guarantees are enforced by automated contract tests.

For full semantics and server-side guidance, see:

→ **[`docs/sdk-v1.md`](docs/sdk-v1.md)**

---

## Repository Structure

```text
aiur-js/
  packages/
    aiur-io/        → meta package (recommended)
    core/           → @aiur-io/core
    react/          → @aiur-io/react
    next/           → @aiur-io/next
  docs/
    sdk-v1.md
  tests/
    contract/
```

---

## Versioning

All packages share a unified semantic version.

Breaking changes result in a major version bump.

---

## Status

**v1 — production ready**

The public APIs of `@aiur-io/core`, `@aiur-io/react`, and `@aiur-io/next`
are considered stable.

---

## License

MIT
