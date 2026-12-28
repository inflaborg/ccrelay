/* eslint-disable @typescript-eslint/naming-convention -- HTTP headers */
import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropicBody, startAbortablePost, startItEnv, stopItEnv, type ItEnv } from "../fixtures";

describe("Integration: Client disconnect", () => {
  let env: ItEnv | undefined;

  afterEach(async () => {
    await stopItEnv(env);
    env = undefined;
  });

  it("releases the worker and upstream connection after the client disconnects", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 10, requestTimeout: 30 },
    });

    const req = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("first"));
    await env.mock.waitForRequests(1, 2000);
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(1);

    req.abort();
    await env.server.waitForIdle();
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(0);
    await vi.waitFor(() => {
      expect(env!.mock.getPendingRequests()).toHaveLength(0);
    });
    await req.done;
  });

  it("accepts the next request after a client disconnect", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 10, requestTimeout: 30 },
    });

    const req = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("first"));
    await env.mock.waitForRequests(1, 2000);
    req.abort();
    await env.server.waitForIdle();
    await req.done;

    env.mock.reset();
    env.mock.onPost("/v1/messages", {
      status: 200,
      body: {
        id: "msg_next",
        type: "message",
        role: "assistant",
        content: [],
        model: "test-model",
      },
    });

    const next = await fetch(`${env.server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(anthropicBody("second")),
    });
    expect(next.status).toBe(200);
  });

  it("releases every worker after concurrent client disconnects", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 3, maxQueueSize: 10, requestTimeout: 30 },
    });

    const requests = [1, 2, 3].map(i =>
      startAbortablePost(env!.server.baseUrl, "/v1/messages", anthropicBody(String(i)))
    );
    await env.mock.waitForRequests(3, 2000);
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(3);

    for (const req of requests) {
      req.abort();
    }
    await env.server.waitForIdle();
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(0);
    await Promise.all(requests.map(req => req.done));
  });
});
