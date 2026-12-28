/* eslint-disable @typescript-eslint/naming-convention -- HTTP headers */
import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropicBody, startAbortablePost, startItEnv, stopItEnv, type ItEnv } from "../fixtures";
import { createSSEStreamChunks } from "../utils";

describe("Integration: SSE stream", () => {
  let env: ItEnv | undefined;

  afterEach(async () => {
    await stopItEnv(env);
    env = undefined;
  });

  it("IT02-01: streams an SSE response to the client", async () => {
    env = await startItEnv({
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 10 },
    });
    env.mock.reset();
    env.mock.onSSE("/v1/messages", "POST", {
      status: 200,
      chunks: createSSEStreamChunks("Hello world!"),
      chunkDelay: 20,
      headers: { "Content-Type": "text/event-stream" },
    });

    const res = await fetch(`${env.server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ ...anthropicBody(), stream: true }),
    });
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type") ?? "").toContain("text/event-stream");
    expect(text).toContain("message_start");
    expect(text).toContain("Hello world!");
  });

  it("IT02-02: releases the worker after the client disconnects mid-stream", async () => {
    env = await startItEnv({
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 10 },
    });
    env.mock.reset();
    env.mock.onSSE("/v1/messages", "POST", {
      status: 200,
      chunks: [
        ...createSSEStreamChunks("Part 1"),
        ...createSSEStreamChunks("Part 2"),
        ...createSSEStreamChunks("Part 3"),
      ],
      chunkDelay: 150,
      headers: { "Content-Type": "text/event-stream" },
    });

    const req = startAbortablePost(env.server.baseUrl, "/v1/messages", {
      ...anthropicBody(),
      stream: true,
    });
    await env.mock.waitForRequests(1, 2000);
    req.abort();
    await env.server.waitForIdle();
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(0);
    await req.done;

    env.mock.reset();
    env.mock.onPost("/v1/messages", {
      status: 200,
      body: { id: "msg_ok", type: "message", role: "assistant", content: [], model: "test-model" },
    });
    const next = await fetch(`${env.server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(anthropicBody("after")),
    });
    expect(next.status).toBe(200);
  });

  it("IT02-03: passes through an upstream SSE error status", async () => {
    env = await startItEnv({
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 10 },
    });
    env.mock.reset();
    env.mock.onPost("/v1/messages", {
      status: 500,
      body: { error: { type: "internal_error", message: "Upstream error" } },
    });

    const res = await fetch(`${env.server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(anthropicBody()),
    });
    expect(res.status).toBe(500);
  });

  it("IT02-04: records the client-visible result when upstream ends a partial SSE stream", async () => {
    env = await startItEnv({
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 10 },
    });
    env.mock.reset();
    env.mock.onSSE("/v1/messages", "POST", {
      status: 200,
      chunks: createSSEStreamChunks("Partial").slice(0, 2),
      chunkDelay: 50,
      headers: { "Content-Type": "text/event-stream" },
    });

    const res = await fetch(`${env.server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ ...anthropicBody(), stream: true }),
    });
    const text = await res.text();
    // Observed on the real proxy after migration; keep the assertion tied to that result.
    expect(res.status).toBe(200);
    expect(text).toContain("message_start");
  });

  it("IT02-05: queues SSE requests when the worker pool is busy", async () => {
    env = await startItEnv({
      hang: true,
      concurrency: { enabled: true, maxWorkers: 1, maxQueueSize: 10, requestTimeout: 10 },
    });

    const first = startAbortablePost(env.server.baseUrl, "/v1/messages", {
      ...anthropicBody("first"),
      stream: true,
    });
    await env.mock.waitForRequests(1, 2000);
    expect(env.server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(1);

    const second = startAbortablePost(env.server.baseUrl, "/v1/messages", {
      ...anthropicBody("second"),
      stream: true,
    });
    await vi.waitFor(() => {
      expect(env!.server.queue.getDefaultQueue()?.getStats().queueLength).toBeGreaterThanOrEqual(1);
    });

    first.abort();
    second.abort();
    await Promise.all([first.done, second.done]);
  });
});
