# aiur-io

The official JavaScript/TypeScript entrypoint for integrating a Next.js or React application with **Aiur**.

`aiur-io` provides a single, convenient import surface for:

- Initializing Aiur in a browser environment
- Tracking structured events (`track`)
- Identifying users (`identify`)
- Using the React provider (`AiurProvider`)
- Using the Next.js provider (`AiurNextProvider`)
- Accessing the underlying Aiur client via `useAiur`

Internally, this package re-exports the scoped packages:

- `@aiur-io/core`
- `@aiur-io/react`
- `@aiur-io/next`

Developers who need granular control can install those directly, but most applications should use `aiur-io` as the primary SDK.

---

## Installation

```bash
pnpm add aiur-io
```

---

## Quickstart (Next.js)

```tsx
// app/layout.tsx
import { AiurNextProvider } from "aiur-io";

export default function RootLayout({ children }) {
  return (
    <html>
      <body>
        <AiurNextProvider nexusId={process.env.NEXT_PUBLIC_AIUR_NEXUS_ID!}>
          {children}
        </AiurNextProvider>
      </body>
    </html>
  );
}
```

Tracking an event:

```tsx
"use client";

import { useAiur } from "aiur-io";

export default function Page() {
  const { track } = useAiur();

  return (
    <button onClick={() => track("page_clicked", { page: "home" })}>
      Send Event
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
    <AiurProvider nexusId="nx_demo">
      <Home />
    </AiurProvider>
  );
}

function Home() {
  const { track } = useAiur();
  return (
    <button onClick={() => track("clicked_button", { at: "home" })}>
      Click me
    </button>
  );
}
```

---

## Core API (re-exported)

The following are re-exported from `@aiur-io/core`:

### `init(config)`

Initialize Aiur manually (not required when using providers).

### `track(type, properties, options)`

Emit a structured event.

```ts
track("ui.click", {
  path: "/checkout",
  element: "button",
});
```

### `identify(userId, traits)`

Set or update the current user identity.

---

## React + Next Providers

These are re-exported from their respective scoped packages:

- `AiurProvider` (React)
- `AiurNextProvider` (Next.js)
- `useAiur` for hooks-based access to `track`, `identify`, and client config

---

## Auto-Capture

Auto-capture (clicks, forms, page views, route changes, media interactions) is **disabled by default**.

It can be enabled per Nexus inside the Aiur console.
The SDK fetches config remotely, so toggles apply instantly without redeploying.

---

## When to use `aiur-io` vs scoped packages

- Use **`aiur-io`** for 90% of applications
  (Next.js apps, React apps, typical integration)

- Use **`@aiur-io/core`**, **`@aiur-io/react`**, or **`@aiur-io/next`** when:

  - You want tree-shaken, framework-specific imports
  - You’re writing runtime extensions
  - You’re integrating Aiur into custom environments
  - You need low-level access to the event protocol

---

## Repository

This package is built from the **Aiur JS SDK monorepo**:
[https://github.com/aiur-io/aiur-js](https://github.com/aiur-io/aiur-js)

---

## Versioning

All packages in the Aiur JS SDK follow unified semantic versioning.
Major version bumps indicate breaking changes.

---

## License

MIT
