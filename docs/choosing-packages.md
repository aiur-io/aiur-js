# Choosing the Right Aiur JavaScript SDK Package

Aiur provides multiple JavaScript/TypeScript packages to support different
runtime environments and integration needs.

This guide helps you choose **the correct package** and avoid common mistakes.

---

## Quick decision table

| Your environment / need              | Use this package |
| ------------------------------------ | ---------------- |
| Most apps (recommended)              | `aiur-io`        |
| Browser or server, no framework      | `@aiur-io/core`  |
| React (SPA, Vite, CRA, etc.)         | `@aiur-io/react` |
| Next.js (App Router or Pages Router) | `@aiur-io/next`  |
| Node jobs, workers, cron, APIs       | `@aiur-io/core`  |

---

## The meta package: `aiur-io` (recommended)

**Use this unless you have a strong reason not to.**

```bash
pnpm add aiur-io
```

`aiur-io` re-exports the stable public APIs from:

- `@aiur-io/core`
- `@aiur-io/react`
- `@aiur-io/next`

It gives you:

- the simplest install
- forward compatibility as the SDK evolves
- fewer import decisions up front

Most examples in the docs use `aiur-io`.

---

## `@aiur-io/core`

**Use when:**

- You are on the server (Node, workers, cron jobs)
- You are not using React or Next.js
- You need full control over initialization and delivery
- You are building your own framework integration

```bash
pnpm add @aiur-io/core
```

Key characteristics:

- Framework-agnostic
- Works in browser _and_ server environments
- Provides `init`, `createClient`, `track`, `identify`, `flush`
- No auto-capture
- No routing awareness

### Important rule (servers)

On servers, **do not use the singleton client**.

Always use `createClient()` per request or job:

```ts
const aiur = createClient({ publicKey });
aiur.track("job.completed");
await aiur.flush();
```

This prevents identity bleed across concurrent requests.

---

## `@aiur-io/react`

**Use when:**

- You are building a client-side React application
- You want a provider + hook model
- You want optional automatic interaction capture

```bash
pnpm add @aiur-io/react
```

What it adds on top of core:

- `AiurProvider`
- `useAiur()` hook
- Optional auto-capture (clicks, forms, media)
- Remote SDK configuration access

What it does **not** do:

- Server-side instrumentation
- Routing awareness
- Next.js-specific behavior

---

## `@aiur-io/next`

**Use when:**

- You are building a Next.js application
- You want route tracking (`page.view`, `route.change`)
- You want compatibility with both App Router and Pages Router

```bash
pnpm add @aiur-io/next
```

What it adds:

- `AiurNextProvider`
- Client-side route awareness
- Remote-controlled route auto-capture

What it does **not** do:

- Server-side instrumentation
- Middleware or data-fetching hooks
- Anything outside the browser runtime

---

## Common mistakes to avoid

### Using the core singleton on servers

This can cause identity bleed.

Use `createClient()` instead.

---

### Expecting auto-capture from `@aiur-io/core`

Auto-capture only exists in:

- `@aiur-io/react`
- `@aiur-io/next`

---

### Expecting route tracking in plain React

Route tracking is **Next.js only** and lives in `@aiur-io/next`.

---

### Treating Aiur as a metrics SDK

Aiur is for **verified operations**, not dashboards or vanity analytics.

---

## When in doubt

If you are unsure which package to use:

**Start with `aiur-io`.**

You can always migrate to a lower-level package later without changing your
event model or breaking compatibility.

---

## Design philosophy (why this split exists)

The SDK is intentionally layered:

- **Core**: correctness, delivery, verification
- **React**: ergonomics, auto-capture
- **Next**: routing awareness
- **Meta**: simplicity and forward compatibility

This keeps guarantees strong and avoids framework leakage.

---

If you believe you need a package that does not exist yet, that is usually a
signal to start from `@aiur-io/core` and build upward.
