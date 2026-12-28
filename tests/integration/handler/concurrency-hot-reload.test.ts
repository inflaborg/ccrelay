/* eslint-disable @typescript-eslint/naming-convention -- HTTP headers */
import { afterEach, describe, expect, it } from "vitest";
import { anthropicBody, startItEnv, stopItEnv, waitForPending, type ItEnv } from "../fixtures";

describe("Integration: Concurrency hot reload", () => {
  let env: ItEnv | undefined;

  afterEach(async () => {
    await stopItEnv(env);
    env = undefined;
  });

  it("IT17-01: processes a second request in parallel after maxWorkers hot reload", async () => {
    env = await startItEnv({
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 10, requestTimeout: 30 },
    });
    env.mock.pauseResponses();

    const first = fetch(`${env.server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(anthropicBody("one")),
    });
    await waitForPending(env.mock, 1);
    expect(env.mock.getPendingRequests()).toHaveLength(1);

    env.server.updateConcurrency({
      enabled: true,
      maxWorkers: 2,
      maxQueueSize: 10,
      requestTimeout: 30,
    });

    const second = fetch(`${env.server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(anthropicBody("two")),
    });
    await waitForPending(env.mock, 2);
    expect(env.mock.getPendingRequests()).toHaveLength(2);

    env.mock.resumeResponses();
    const [res1, res2] = await Promise.all([first, second]);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
  });
});
