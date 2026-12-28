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

describe("Integration: Queue full", () => {
  let env: ItEnv | undefined;

  afterEach(async () => {
    await stopItEnv(env);
    env = undefined;
  });

  it("IT07-01: rejects a request when the waiting queue is full", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 1, requestTimeout: 10 },
    });

    const first = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("first"));
    await env.mock.waitForRequests(1, 2000);
    const second = startAbortablePost(env.server.baseUrl, "/v1/messages", anthropicBody("second"));
    await vi.waitFor(() => {
      expect(env!.server.queue.getDefaultQueue()?.getStats().queueLength).toBe(1);
    });

    const third = await postMessages(env.server, "third");
    expect(third.status).toBe(503);
    expect(errorMessage(third.body)).toMatch(/^Queue is full \(\d+\/\d+ waiting\)/);

    first.abort();
    second.abort();
    await Promise.all([first.done, second.done]);
  });

  it("IT07-02: accepts requests while a worker is available", async () => {
    env = await startItEnv({
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 1, requestTimeout: 10 },
    });

    const [first, second] = await Promise.all([
      postMessages(env.server, "first"),
      postMessages(env.server, "second"),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
  });
});
