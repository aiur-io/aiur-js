# Aiur Next.js SDK — Public Specification (v1)

`@aiur-io/next` integrates Aiur with Next.js routing.

It extends `@aiur-io/react` with client-side route awareness.

---

## Public API

### `AiurNextProvider`

```ts
export function AiurNextProvider(props: AiurNextProviderProps): JSX.Element;
```

Responsibilities:

- Wraps `AiurProvider`
- Observes client-side navigation
- Emits routing events when enabled

---

## Route tracking

When enabled via remote config, the SDK emits:

- `page.view`
- `route.change`

Characteristics:

- Client-side only
- Query-only URL changes are ignored
- URLs are sanitized
- No SSR interference

---

## Control modes

Route tracking is controlled by:

- Remote SDK configuration (default)
- Optional local override:

  - `"remote"` (default)
  - `"on"`
  - `"off"`

---

## Guarantees

All guarantees from `@aiur-io/react` and `@aiur-io/core` apply.

No additional persistence or delivery behavior is introduced.

---

For full delivery semantics:

→ [`docs/sdk-v1.md`](sdk-v1.md)
