"use client";

/**
 * @aiur-io/react – autocapture
 *
 * Optional React component for automatically capturing:
 *   - Click interactions
 *   - Form submissions
 *   - Media interactions (play, pause, seek)
 *
 * Behavior:
 *   - Off by default; controlled by SdkConfig.autoCapture in the Aiur console
 *     when mode="remote" (the default).
 *   - Can be forced on or off per-app via the `mode` prop.
 *   - Respects SdkConfig.filters.ignoreSelectors / redactSelectors.
 *   - Respects SdkConfig.sampling.[clicks|forms|media] when present.
 *
 * Safety:
 *   - Does NOT capture form field values.
 *   - Limits captured text for clicks and media.
 */

import { useEffect } from "react";
import { useAiur } from "./context";
import type { SdkConfig } from "@aiur-io/core";
import type { AutoCaptureOptions } from "./provider";

export type AutoCaptureMode = "remote" | "on" | "off";

export type AiurAutoCaptureProps = {
  /**
   * Controls how autocapture is enabled:
   *  - "remote" (default): obey SdkConfig.autoCapture.* flags
   *  - "on": enable clicks/forms/media regardless of remote flags
   *  - "off": disable all autocapture
   */
  mode?: AutoCaptureMode;

  /**
   * Optional per-category override. When provided, values take precedence over
   * remote config for that category.
   */
  overrides?: AutoCaptureOptions;
};

/**
 * AiurAutoCapture
 *
 * Mount this component inside AiurProvider to enable autocapture in React apps:
 *
 *   <AiurProvider publicKey="aiur_pk_test_demo">
 *     <AiurAutoCapture />
 *     <App />
 *   </AiurProvider>
 */
export function AiurAutoCapture({
  mode = "remote",
  overrides,
}: AiurAutoCaptureProps): null {
  const { track, config } = useAiur();

  useEffect(() => {
    if (!isBrowser()) return;

    const sdkConfig = config.sdk;
    const routeRemote = mode === "remote";
    const o = overrides ?? {};

    const auto = sdkConfig?.autoCapture ?? {};
    const filters = sdkConfig?.filters ?? {};
    const sampling = sdkConfig?.sampling;

    // Determine which categories are enabled
    const clicksEnabled =
      mode === "on" ||
      (mode !== "off" && routeRemote && (o.clicks ?? auto.clicks) === true);
    const formsEnabled =
      mode === "on" ||
      (mode !== "off" && routeRemote && (o.forms ?? auto.forms) === true);
    const mediaEnabled =
      mode === "on" ||
      (mode !== "off" && routeRemote && (o.media ?? auto.media) === true);

    if (!clicksEnabled && !formsEnabled && !mediaEnabled) {
      return;
    }

    const ignoreSelectors = filters.ignoreSelectors ?? [];
    const redactSelectors = filters.redactSelectors ?? [];

    const cleanupFns: Array<() => void> = [];

    if (clicksEnabled) {
      const handler = (event: MouseEvent) => {
        if (!shouldSample("clicks", sdkConfig)) return;

        const target = event.target as Element | null;
        const element = findClickableTarget(target, ignoreSelectors);
        if (!element) return;

        const redacted = isRedactedElement(element, redactSelectors);

        const name =
          element.getAttribute("data-aiur-name") ??
          element.getAttribute("name") ??
          element.getAttribute("id") ??
          undefined;

        const tag = element.tagName.toLowerCase();
        const id = element.id || undefined;
        const role = element.getAttribute("role") || undefined;
        const href =
          tag === "a"
            ? sanitizeUrlLike(
                (element as HTMLAnchorElement).getAttribute("href")
              )
            : undefined;

        const text =
          !redacted && shouldCaptureTextForElement(element)
            ? truncate(normalizeWhitespace(element.textContent || ""), 120)
            : undefined;

        const ariaLabel =
          !redacted && !text
            ? truncate(
                normalizeWhitespace(element.getAttribute("aria-label") || ""),
                120
              ) || undefined
            : undefined;

        track("ui.click", {
          name,
          tag,
          id,
          role,
          href,
          text,
          ariaLabel,
          x: event.clientX,
          y: event.clientY,
        });
      };

      window.addEventListener("click", handler, true);
      cleanupFns.push(() =>
        window.removeEventListener("click", handler, true)
      );
    }

    if (formsEnabled) {
      const handler = (event: Event) => {
        if (!shouldSample("forms", sdkConfig)) return;

        const form = event.target as HTMLFormElement | null;
        if (!form || form.nodeName !== "FORM") return;
        if (isIgnoredElement(form, ignoreSelectors)) return;

        const name =
          form.getAttribute("data-aiur-name") ??
          form.getAttribute("name") ??
          form.getAttribute("id") ??
          undefined;

        const method = (form.method || "GET").toUpperCase();
        const action = sanitizeUrlLike(form.action) || undefined;

        // Collect high-level field metadata without values
        const fields = Array.from(form.elements)
          .filter((el): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement => {
            const t = el as HTMLElement;
            return (
              t.tagName === "INPUT" ||
              t.tagName === "SELECT" ||
              t.tagName === "TEXTAREA"
            );
          })
          .map((el) => {
            const field = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
            const tag = field.tagName.toLowerCase();
            const type =
              tag === "input"
                ? (field as HTMLInputElement).type || "text"
                : tag;
            const fieldName = field.name || undefined;

            return {
              name: fieldName,
              type,
            };
          });

        track("ui.form_submit", {
          name,
          method,
          action,
          fieldCount: fields.length,
          fields,
        });
      };

      window.addEventListener("submit", handler, true);
      cleanupFns.push(() =>
        window.removeEventListener("submit", handler, true)
      );
    }

    if (mediaEnabled) {
      const handleMediaEvent = (type: "play" | "pause" | "seeked") => {
        return (event: Event) => {
          if (!shouldSample("media", sdkConfig)) return;

          const el = event.target as HTMLMediaElement | null;
          if (!el || !isMediaElement(el)) return;
          if (isIgnoredElement(el, ignoreSelectors)) return;

          const name =
            el.getAttribute("data-aiur-name") ??
            el.getAttribute("id") ??
            undefined;

          const tag = el.tagName.toLowerCase();
          const src = sanitizeUrlLike(el.currentSrc || el.src) || undefined;

          track(
            type === "play"
              ? "media.play"
              : type === "pause"
              ? "media.pause"
              : "media.seek",
            {
              name,
              tag,
              src,
              currentTime: el.currentTime,
              duration: isFinite(el.duration) ? el.duration : undefined,
              muted: el.muted,
              volume: el.volume,
            }
          );
        };
      };

      const playHandler = handleMediaEvent("play");
      const pauseHandler = handleMediaEvent("pause");
      const seekHandler = handleMediaEvent("seeked");

      window.addEventListener("play", playHandler, true);
      window.addEventListener("pause", pauseHandler, true);
      window.addEventListener("seeked", seekHandler, true);

      cleanupFns.push(() => {
        window.removeEventListener("play", playHandler, true);
        window.removeEventListener("pause", pauseHandler, true);
        window.removeEventListener("seeked", seekHandler, true);
      });
    }

    return () => {
      for (const fn of cleanupFns) {
        fn();
      }
    };
  }, [
    track,
    config.sdk,
    mode,
    overrides?.clicks,
    overrides?.forms,
    overrides?.media,
  ]);

  return null;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function sanitizeUrlLike(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith("#")) return undefined;
  try {
    const u = new URL(raw, window.location.origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    return undefined;
  }
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return value.slice(0, maxLength) + "…";
}

function matchesAnySelector(
  element: Element,
  selectors: string[]
): boolean {
  if (!selectors.length) return false;
  for (const sel of selectors) {
    try {
      if (element.matches(sel)) return true;
    } catch {
      // ignore invalid selectors
    }
  }
  return false;
}

function isIgnoredElement(
  element: Element,
  ignoreSelectors: string[]
): boolean {
  if (element.hasAttribute("data-aiur-ignore")) return true;
  return matchesAnySelector(element, ignoreSelectors);
}

function isRedactedElement(
  element: Element,
  redactSelectors: string[]
): boolean {
  if (element.hasAttribute("data-aiur-redact")) return true;
  // Ancestor-aware redaction: if a container is redacted, children are redacted.
  let el: Element | null = element;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.hasAttribute("data-aiur-redact")) return true;
    if (matchesAnySelector(el, redactSelectors)) return true;
    el = el.parentElement;
  }
  return false;
}

function isInteractiveRole(role: string | null): boolean {
  if (!role) return false;
  const r = role.toLowerCase();
  // Conservative list of roles that generally imply direct user interaction.
  return (
    r === "button" ||
    r === "link" ||
    r === "menuitem" ||
    r === "tab" ||
    r === "switch" ||
    r === "checkbox" ||
    r === "radio" ||
    r === "option"
  );
}

function hasInteractiveTabIndex(el: Element): boolean {
  const v = el.getAttribute("tabindex");
  if (v == null) return false;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0;
}

function findClickableTarget(
  start: Element | null,
  ignoreSelectors: string[]
): Element | null {
  let el: Element | null = start;

  while (el && el !== document.body && el !== document.documentElement) {
    if (isIgnoredElement(el, ignoreSelectors)) {
      return null;
    }

    const tag = el.tagName.toLowerCase();
    if (
      tag === "button" ||
      tag === "a" ||
      el.hasAttribute("data-aiur-name") ||
      isInteractiveRole(el.getAttribute("role")) ||
      hasInteractiveTabIndex(el) ||
      // Some apps attach handlers without semantic tags; allow explicit opt-in.
      el.hasAttribute("onclick")
    ) {
      return el;
    }

    el = el.parentElement;
  }

  return null;
}

function shouldCaptureTextForElement(element: Element): boolean {
  const tag = element.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea") return false;
  const h = element as HTMLElement;
  if (typeof h.isContentEditable === "boolean" && h.isContentEditable) {
    return false;
  }
  if (element.getAttribute("aria-hidden") === "true") return false;
  return true;
}

function isMediaElement(el: Element): el is HTMLMediaElement {
  const tag = el.tagName.toLowerCase();
  return tag === "video" || tag === "audio";
}

function shouldSample(
  kind: "clicks" | "forms" | "media",
  sdkConfig: SdkConfig | null | undefined
): boolean {
  const sampling = sdkConfig?.sampling;
  if (!sampling) return true;

  const cfg = sampling[kind];
  if (!cfg) return true;

  if (!cfg.enabled) return false;

  const rate = cfg.rate;
  if (rate >= 1) return true;
  if (rate <= 0) return false;

  return Math.random() < rate;
}
