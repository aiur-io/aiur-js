import type { AiurConfig } from "./types";

const DEFAULT_EVENTS_ENDPOINT = "https://capture.aiur.io/events";

export function resolveEventsEndpoint(
  cfg: AiurConfig | null | undefined
): string {
  return (cfg?.endpoint as string | undefined) ?? DEFAULT_EVENTS_ENDPOINT;
}

export function resolveBatchEndpoint(eventsEndpoint: string): string {
  const u = new URL(eventsEndpoint);
  // Contract: ingest endpoint must end with /events; preserve any prefix.
  u.pathname = u.pathname.replace(/\/events\/?$/, "/events/batch");
  u.search = "";
  u.hash = "";
  return u.toString();
}

export function resolveConfigEndpoint(eventsEndpoint: string): string {
  const u = new URL(eventsEndpoint);
  // Preserve any prefix by replacing trailing /events with /sdk-config.
  u.pathname = u.pathname.replace(/\/events\/?$/, "/sdk-config");
  u.search = "";
  u.hash = "";
  return u.toString();
}
