import { z } from "zod";
import type { AiurConfig, SdkConfig } from "./types";

function endsWithEventsPath(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    // Require the ingest endpoint to end with /events (optional trailing slash).
    return /\/events\/?$/.test(u.pathname);
  } catch {
    return false;
  }
}

export const AiurConfigSchema = z
  .object({
    publicKey: z
      .string()
      .min(1)
      .refine((v: string) => v.startsWith("aiur_pk_"), {
        message: "publicKey must start with aiur_pk_",
      }),
    endpoint: z
      .string()
      .url()
      .optional()
      .refine((v) => (v ? endsWithEventsPath(v) : true), {
        message: "endpoint must be a URL ending in /events",
      }),
    env: z.string().optional(),
    debug: z.boolean().optional(),
    transport: z
      .object({
        send: z.function(),
        sendBatch: z.function().optional(),
        flush: z.function().optional(),
      })
      .catchall(z.unknown())
      .optional(),
    getAuthToken: z.function().optional(),
    maxPersistAttempts: z.number().int().min(0).optional(),
    maxPersistAgeMs: z.number().int().min(0).optional(),
  })
  .catchall(z.unknown());

export function validateConfig(
  cfg: AiurConfig
): { ok: true } | { ok: false; error: string } {
  const res = AiurConfigSchema.safeParse(cfg);
  if (!res.success) {
    return {
      ok: false,
      error: res.error.issues[0]?.message ?? "Invalid config",
    };
  }
  return { ok: true };
}

const SamplingRuleSchema = z.object({
  enabled: z.boolean(),
  rate: z.number().min(0).max(1),
});

export const SdkConfigSchema = z
  .object({
    version: z.literal(1),
    autoCapture: z
      .object({
        clicks: z.boolean().optional(),
        forms: z.boolean().optional(),
        routeChanges: z.boolean().optional(),
        media: z.boolean().optional(),
      })
      .optional()
      .default({}),
    filters: z
      .object({
        ignoreSelectors: z.array(z.string()).optional(),
        redactSelectors: z.array(z.string()).optional(),
      })
      .optional(),
    sampling: z
      .object({
        clicks: SamplingRuleSchema.optional(),
        forms: SamplingRuleSchema.optional(),
        routeChanges: SamplingRuleSchema.optional(),
        media: SamplingRuleSchema.optional(),
      })
      .optional(),
  })
  .catchall(z.unknown());

export function validateSdkConfig(input: unknown): SdkConfig | null {
  const res = SdkConfigSchema.safeParse(input);
  if (!res.success) return null;
  return res.data as SdkConfig;
}
