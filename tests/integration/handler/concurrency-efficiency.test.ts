/* eslint-disable @typescript-eslint/naming-convention -- HTTP headers */
import { afterEach, describe, expect, it } from "vitest";
import { anthropicBody, startItEnv, stopItEnv, waitForPending, type ItEnv } from "../fixtures";

describe("Integration: Concurrency efficiency", () => {
  let env: ItEnv | undefined;

  afterEach(async () => {
    await stopItEnv(env);
    env = undefined;
  });

  it.each([2, 5])("runs at most %s upstream requests at once", async maxWorkers => {
    env = await startItEnv({
      concurrency: { enabled: true, maxWorkers, maxQueueSize: 20, requestTimeout: 10 },
    });
    env.mock.pauseResponses();

    const pending = Array.from({ length: maxWorkers + 2 }, (_, i) =>
      fetch(`${env!.server.baseUrl}/v1/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(anthropicBody(String(i))),
      })
    );

    await waitForPending(env.mock, maxWorkers);
    expect(env.mock.getPendingRequests()).toHaveLength(maxWorkers);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(env.mock.getPendingRequests()).toHaveLength(maxWorkers);

    env.mock.resumeResponses();
    const results = await Promise.all(pending);
    for (const res of results) {
      expect(res.status).toBe(200);
    }
  });

  it("processes requests one at a time when maxWorkers is 1", async () => {
    env = await startItEnv({
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 10, requestTimeout: 10 },
    });
    env.mock.pauseResponses();

    const first = fetch(`${env.server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(anthropicBody("first")),
    });
    await waitForPending(env.mock, 1);

    const second = fetch(`${env.server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(anthropicBody("second")),
    });
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(env.mock.getPendingRequests()).toHaveLength(1);
    expect(env.mock.getReceivedRequestCount()).toBe(1);

    env.mock.resumeResponses();
    const [res1, res2] = await Promise.all([first, second]);
    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(env.mock.getReceivedRequestCount()).toBe(2);
  });
});
