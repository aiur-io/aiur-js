import {
  init,
  track,
  createClient,
  type AiurEvent,
  type AiurConfig,
  type SdkConfig,
} from "aiur-io";

// Basic runtime surface should exist
init({ publicKey: "aiur_pk_test_demo" });
track("consumer.test", { ok: true });

// Types should resolve
const cfg: AiurConfig = {
  publicKey: "aiur_pk_test_demo",
  env: "dev",
};

const client = createClient(cfg);
client.track("consumer.client", { n: 1 });

const e: AiurEvent = {
  version: 1,
  eventId: "00000000-0000-4000-8000-000000000000",
  type: "x",
  timestamp: new Date().toISOString(),
};

void e;

const remote: SdkConfig | null = null;
void remote;
