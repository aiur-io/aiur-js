"use client";

/**
 * @aiur-io/next – routing
 *
 * RouteTracker is a lightweight, Next-compatible client component that
 * observes client-side navigation and emits page-level events through
 * the Aiur React SDK.
 *
 * Design goals:
 *   - Framework-agnostic enough to work across Next.js router variants.
 *   - Avoid hard dependency on Next router internals.
 *   - Keep behavior safe and conservative.
 *
 * Current behavior:
 *   - Emits a "page.view" event on initial mount.
 *   - Emits a "route.change" + "page.view" whenever the browser URL changes
 *     due to pushState/replaceState or history navigation (back/forward).
 *
 * Future behavior:
 *   - May consult SdkConfig (autoCapture.routeChanges) to enable/disable
 *     tracking dynamically.
 *   - May integrate with Next's router APIs for more precise semantics.
 */

import React, { useEffect, useRef } from "react";
import { useAiur } from "@aiur-io/react";

type UrlSnapshot = {
  href: string;
  path: string;
};

export type RouteTrackingMode = "remote" | "on" | "off";

type RouteTrackerProps = {
  mode?: RouteTrackingMode;
};

export function RouteTracker({
  mode = "remote",
}: RouteTrackerProps): React.ReactElement | null {
  const { track, config } = useAiur();
  const lastUrlRef = useRef<UrlSnapshot | null>(null);

  useEffect(() => {
    if (!isBrowser()) {
      return;
    }

    const routeEnabled =
      mode === "on" ||
      (mode === "remote" && config.sdk?.autoCapture?.routeChanges === true);

    if (!routeEnabled) {
      return;
    }

    const current = snapshotUrl();
    lastUrlRef.current = current;

    const safeUrl = sanitizeUrl(current.href);
    const safePath = sanitizePath(current.href);

    // Initial page view
    track("page.view", {
      path: safePath ?? undefined,
      url: safeUrl ?? undefined,
    });

    // Install history listeners for SPA-style route changes
    const cleanupHistory = installHistoryListener((next) => {
      const prev = lastUrlRef.current;
      // Compare sanitized href so query-only changes do not create noisy events.
      if (!prev || sanitizeUrl(prev.href) === sanitizeUrl(next.href)) {
        return;
      }

      const fromUrl = sanitizeUrl(prev.href);
      const toUrl = sanitizeUrl(next.href);
      const fromPath = sanitizePath(prev.href);
      const toPath = sanitizePath(next.href);

      // Emit route.change
      track("route.change", {
        fromPath: fromPath ?? undefined,
        toPath: toPath ?? undefined,
        fromUrl: fromUrl ?? undefined,
        toUrl: toUrl ?? undefined,
      });

      // Emit a new page.view
      track("page.view", {
        path: toPath ?? undefined,
        url: toUrl ?? undefined,
      });

      lastUrlRef.current = next;
    });

    // Also listen to popstate/hashchange as a safety net
    const onPopOrHash = () => {
      const next = snapshotUrl();
      const prev = lastUrlRef.current;
      if (!prev || sanitizeUrl(prev.href) === sanitizeUrl(next.href)) return;

      const fromUrl = sanitizeUrl(prev.href);
      const toUrl = sanitizeUrl(next.href);
      const fromPath = sanitizePath(prev.href);
      const toPath = sanitizePath(next.href);

      track("route.change", {
        fromPath: fromPath ?? undefined,
        toPath: toPath ?? undefined,
        fromUrl: fromUrl ?? undefined,
        toUrl: toUrl ?? undefined,
      });

      track("page.view", {
        path: toPath ?? undefined,
        url: toUrl ?? undefined,
      });

      lastUrlRef.current = next;
    };

    window.addEventListener("popstate", onPopOrHash);
    window.addEventListener("hashchange", onPopOrHash);

    return () => {
      cleanupHistory();
      window.removeEventListener("popstate", onPopOrHash);
      window.removeEventListener("hashchange", onPopOrHash);
    };
  }, [track, mode, config.sdk]);

  return null;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function snapshotUrl(): UrlSnapshot {
  const href = window.location.href;
  const path = window.location.pathname + window.location.search;
  return { href, path };
}

function sanitizeUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

function sanitizePath(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.pathname;
  } catch {
    return null;
  }
}

/**
 * Monkey-patch history.pushState and history.replaceState to dispatch
 * a custom event whenever they are called. This is a common pattern in
 * SPA routing and allows us to observe client-side navigations without
 * depending on framework-specific router APIs.
 */
function installHistoryListener(cb: (next: UrlSnapshot) => void): () => void {
  if (!isBrowser() || !window.history) {
    return () => {};
  }

  const history = window.history;
  const originalPushState = history.pushState;
  const originalReplaceState = history.replaceState;

  const notify = () => cb(snapshotUrl());

  function wrappedPushState(
    this: History,
    data: any,
    unused: string,
    url?: string | URL | null
  ): void {
    originalPushState.apply(this, [data, unused, url]);
    notify();
  }

  function wrappedReplaceState(
    this: History,
    data: any,
    unused: string,
    url?: string | URL | null
  ): void {
    originalReplaceState.apply(this, [data, unused, url]);
    notify();
  }

  history.pushState = wrappedPushState as typeof history.pushState;
  history.replaceState = wrappedReplaceState as typeof history.replaceState;

  return () => {
    history.pushState = originalPushState;
    history.replaceState = originalReplaceState;
  };
}
