# Aiur React SDK — Public Specification (v1)

`@aiur-io/react` binds the core Aiur client to React.

It provides ergonomic access to the SDK while preserving all delivery and
correctness guarantees of `@aiur-io/core`.

---

## Public API

### `AiurProvider`

```ts
export function AiurProvider(props: AiurProviderProps): JSX.Element;
```

Responsibilities:

- Initializes the core SDK
- Provides React context
- Mounts optional auto-capture wiring
- Exposes resolved SDK configuration

---

### `useAiur`

```ts
export function useAiur(): {
  track: typeof track;
  identify: typeof identify;
  config: {
    sdk: SdkConfig | null;
    client: AiurConfig | null;
  };
};
```

---

## Auto-capture behavior

- Auto-capture is **off by default**
- Enabled only via remote SDK configuration
- Categories are independently controlled
- Local overrides may disable categories

Captured data is metadata-only and safe by default.

---

## Guarantees

All guarantees from `@aiur-io/core` apply.

The React layer adds no new delivery semantics.

---

For full delivery semantics:

→ [`docs/sdk-v1.md`](sdk-v1.md)
