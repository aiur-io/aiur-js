# @aiur-io/react

React bindings for the Aiur JavaScript / TypeScript SDK.

This package provides idiomatic React primitives for integrating Aiur into
client-side React applications. It builds on top of `@aiur-io/core` and
adds:

- A top-level provider (`AiurProvider`)
- A hook for emitting events (`useAiur`)
- Optional automatic capture of user interactions (clicks, forms, media)
- Access to remotely managed SDK configuration

Most React applications should install the unified entrypoint instead:

```bash
pnpm add aiur-io
# or
npm install aiur-io
# or
yarn add aiur-io
# or
bun add aiur-io
```

Use `@aiur-io/react` directly when you want explicit control over React
integration without the Next.js routing layer.

---

## Installation

```bash
pnpm add @aiur-io/react
# or
npm install @aiur-io/react
# or
yarn add @aiur-io/react
# or
bun add @aiur-io/react
```

---

## What this package does (and does not do)

### Provides

- React context for the Aiur client
- `useAiur()` hook for `track` and `identify`
- Automatic interaction capture (optional, remote-controlled)
- Safe default initialization of `@aiur-io/core` in the browser

### Does NOT provide

- Server-side support (use `@aiur-io/core` directly)
- Next.js routing awareness (use `@aiur-io/next`)
- Any business logic, analytics UI, or dashboards

---

## Quickstart

Wrap your application near the root:

```tsx
import { AiurProvider } from "@aiur-io/react";

export default function App({ children }: { children: React.ReactNode }) {
  return <AiurProvider publicKey="aiur_pk_test_demo">{children}</AiurProvider>;
}
```

Emit events anywhere in the tree:

```tsx
import { useAiur } from "@aiur-io/react";

function ExampleButton() {
  const { track } = useAiur();

  return (
    <button onClick={() => track("demo.click", { location: "home" })}>
      Click me
    </button>
  );
}
```

---

## `useAiur()` hook

```ts
const { track, identify, config } = useAiur();
```

### Returned values

- `track(type, properties?, options?)`
- `identify(userId, traits?, options?)`
- `config.sdk` – remote SDK configuration (`SdkConfig | null`)
- `config.client` – client initialization config (`AiurConfig | null`)

Example:

```tsx
const { track, identify, config } = useAiur();

identify("user_123");

track("profile.updated", {
  source: "settings_page",
});

if (config.sdk?.autoCapture?.clicks) {
  // remote config is available
}
```

---

## Auto-Capture (optional)

When enabled, the SDK can automatically emit:

- Click interactions
- Form submissions (metadata only, never values)
- Media interactions (play / pause / seek)

### Key points

- **Off by default**
- Controlled remotely from the Aiur console
- Changes apply without redeploying
- Safe by default (no form values, sanitized URLs)

Auto-capture is installed automatically by `AiurProvider`.

You can override behavior locally:

```tsx
<AiurProvider publicKey="aiur_pk_test_demo" autoCapture={{ clicks: false }}>
  {children}
</AiurProvider>
```

Local overrides take precedence over remote config for that category.

---

## Configuration

`AiurProvider` accepts the same configuration as `@aiur-io/core`, plus
optional React-specific hints:

```ts
type AiurProviderProps = {
  publicKey: string;
  endpoint?: string;
  env?: "dev" | "staging" | "prod";
  debug?: boolean;

  autoCapture?: {
    clicks?: boolean;
    forms?: boolean;
    media?: boolean;
  };

  children?: React.ReactNode;
};
```

---

## Runtime guarantees

When used in a browser environment, `@aiur-io/react` inherits all guarantees
from `@aiur-io/core`, including:

- At-least-once delivery within a bounded retry window
- Stable event IDs across retries
- Offline persistence via IndexedDB
- ACK-driven deletion
- Deterministic retry and backoff behavior

These guarantees are enforced by automated contract tests.

For full semantics, see:

→ [`docs/sdk-v1.md`](../../docs/sdk-v1.md)

---

## When NOT to use this package

- Server-only environments (Node, workers, cron jobs)
- Next.js applications that need route tracking
- Non-React frameworks

In those cases, use:

- `@aiur-io/core` (server / framework-agnostic)
- `@aiur-io/next` (Next.js)

---

## Versioning

`@aiur-io/react` follows unified semantic versioning with all Aiur JS packages.

Breaking changes result in a major version bump.

---

## License

MIT
