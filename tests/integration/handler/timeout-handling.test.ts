import { afterEach, describe, expect, it } from "vitest";
import { postMessages, startItEnv, stopItEnv, type ItEnv } from "../fixtures";

describe("Integration: Queue timeout does not cap execution", () => {
  let env: ItEnv | undefined;

  afterEach(async () => {
    await stopItEnv(env);
    env = undefined;
  });

  it("completes an upstream response that is slower than requestTimeout", async () => {
    env = await startItEnv({
      delay: 800,
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 10, requestTimeout: 0.3 },
    });

    const res = await postMessages(env.server);
    expect(res.status).toBe(200);
  });
});
