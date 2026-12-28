import { afterEach, describe, expect, it, vi } from "vitest";
import {
  anthropicBody,
  errorMessage,
  postMessages,
  startAbortablePost,
  startItEnv,
  stopItEnv,
  type ItEnv,
} from "../fixtures";

describe("Integration: Queue timeout", () => {
  let env: ItEnv | undefined;

  afterEach(async () => {
    await stopItEnv(env);
    env = undefined;
  });

  it("returns 503 when a task times out in the queue and does not call upstream", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 5, requestTimeout: 0.3 },
    });

    const first = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("first"));
    await env.mock.waitForRequests(1, 2000);
    const before = env.mock.getReceivedRequestCount();

    const timedOut = await postMessages(env.server, "second");
    expect(timedOut.status).toBe(503);
    expect(errorMessage(timedOut.body)).toMatch(/^Task timeout after \d+ms/);
    expect(env.mock.getReceivedRequestCount()).toBe(before);

    first.abort();
    await first.done;
  });

  it("keeps the worker usable after a queue timeout", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 10, requestTimeout: 0.3 },
    });

    const first = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("first"));
    await env.mock.waitForRequests(1, 2000);
    const timedOut = await postMessages(env.server, "second");
    expect(timedOut.status).toBe(503);

    first.abort();
    await env.server.waitForIdle();
    await first.done;

    env.mock.reset();
    env.mock.onPost("/v1/messages", {
      status: 200,
      body: { id: "msg_ok", type: "message", role: "assistant", content: [], model: "test-model" },
    });
    const next = await postMessages(env.server, "third");
    expect(next.status).toBe(200);
  });

  it("times out multiple queued tasks without leaking workers", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 10, requestTimeout: 0.3 },
    });

    const first = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("hold"));
    await env.mock.waitForRequests(1, 2000);

    const results = await Promise.all([
      postMessages(env.server, "q1"),
      postMessages(env.server, "q2"),
      postMessages(env.server, "q3"),
    ]);
    for (const result of results) {
      expect(result.status).toBe(503);
      expect(errorMessage(result.body)).toMatch(/^Task timeout after \d+ms/);
    }
    expect(env.mock.getReceivedRequestCount()).toBe(1);

    first.abort();
    await env.server.waitForIdle();
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(0);
    await first.done;
  });

  it("releases the worker after a queued task times out and the holder disconnects", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 10, requestTimeout: 0.3 },
    });

    const first = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("hold"));
    await env.mock.waitForRequests(1, 2000);
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(1);

    const timedOut = await postMessages(env.server, "queued");
    expect(timedOut.status).toBe(503);
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(1);

    first.abort();
    await env.server.waitForIdle();
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(0);
    await first.done;
  });

  it("returns 503 for overflow and timed-out waiters when the queue is full", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 2, requestTimeout: 0.3 },
    });

    const first = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("hold"));
    await env.mock.waitForRequests(1, 2000);

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => postMessages(env!.server, `overflow-${i}`))
    );
    for (const result of results) {
      expect(result.status).toBe(503);
      expect(errorMessage(result.body)).toMatch(/Queue is full|Task timeout after \d+ms/);
    }

    await vi.waitFor(() => {
      expect(env!.server.queue.getDefaultQueue()?.getStats().queueLength).toBe(0);
    });

    first.abort();
    await first.done;
  });

  it("recovers after a queue-full and timeout burst", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 2, requestTimeout: 0.3 },
    });

    const first = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("hold"));
    await env.mock.waitForRequests(1, 2000);
    await Promise.all(Array.from({ length: 4 }, (_, i) => postMessages(env!.server, `burst-${i}`)));
    first.abort();
    await env.server.waitForIdle();
    await first.done;

    env.mock.reset();
    env.mock.onPost("/v1/messages", {
      status: 200,
      body: { id: "msg_ok", type: "message", role: "assistant", content: [], model: "test-model" },
    });
    const next = await postMessages(env.server, "after");
    expect(next.status).toBe(200);
  });
});
