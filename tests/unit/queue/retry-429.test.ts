/* eslint-disable @typescript-eslint/naming-convention -- HTTP Retry-After header */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConcurrencyManager } from "@/queue/concurrency-manager";
import type { ConcurrencyConfig, ProxyResult, RequestTask } from "@/types";

vi.mock("vscode", () => ({
  window: {
    createOutputChannel: vi.fn().mockReturnValue({
      appendLine: vi.fn(),
      show: vi.fn(),
      clear: vi.fn(),
      dispose: vi.fn(),
    }),
  },
}));

const createMockTask = (id: string): RequestTask => ({
  id,
  method: "POST",
  targetUrl: "https://api.example.com/v1/messages",
  headers: {},
  body: Buffer.from("{}"),
  provider: {
    id: "test",
    name: "Test",
    baseUrl: "https://api.example.com",
    mode: "passthrough",
    apiKey: "sk-test",
    providerType: "anthropic",
  },
  inboundPath: "/v1/messages",
  requestPath: "/v1/messages",
  requestBodyLog: "",
  originalRequestBody: "",
  isOpenAIProvider: false,
  clientSurface: "anthropic",
  originalModel: "claude-sonnet",
  clientId: "client-1",
  createdAt: Date.now(),
});

function result(statusCode: number, headers: Record<string, string> = {}): ProxyResult {
  return { statusCode, headers, duration: 1 };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

describe("ConcurrencyManager retry429", () => {
  let manager: ConcurrencyManager;
  const baseConfig: ConcurrencyConfig = {
    enabled: true,
    maxWorkers: 1,
    maxQueueSize: 10,
    requestTimeout: 0,
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    if (manager) {
      manager.clearQueue(true);
      manager.shutdown();
    }
    vi.useRealTimers();
  });

  it("retries once after 429 and returns the later 200", async () => {
    const executor = vi.fn().mockResolvedValueOnce(result(429)).mockResolvedValueOnce(result(200));
    manager = new ConcurrencyManager(
      { ...baseConfig, retry429: { enabled: true, maxRetries: 3, delayMs: 1000 } },
      executor
    );

    const pending = manager.submit(createMockTask("retry-once"));
    await flushMicrotasks();
    expect(executor).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    const done = await pending;
    expect(done.statusCode).toBe(200);
    expect(executor).toHaveBeenCalledTimes(2);
  });

  it("stops after maxRetries and returns the last 429", async () => {
    const executor = vi.fn().mockResolvedValue(result(429));
    manager = new ConcurrencyManager(
      { ...baseConfig, retry429: { enabled: true, maxRetries: 2, delayMs: 1000 } },
      executor
    );

    const pending = manager.submit(createMockTask("always-429"));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(1000);
    const done = await pending;
    expect(done.statusCode).toBe(429);
    expect(executor).toHaveBeenCalledTimes(3);
  });

  it("lets numeric Retry-After override delayMs", async () => {
    const executor = vi
      .fn()
      .mockResolvedValueOnce(result(429, { "retry-after": "2" }))
      .mockResolvedValueOnce(result(200));
    manager = new ConcurrencyManager(
      { ...baseConfig, retry429: { enabled: true, maxRetries: 3, delayMs: 1000 } },
      executor
    );

    const pending = manager.submit(createMockTask("retry-after"));
    await flushMicrotasks();
    expect(executor).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1999);
    await flushMicrotasks();
    expect(executor).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const done = await pending;
    expect(done.statusCode).toBe(200);
    expect(executor).toHaveBeenCalledTimes(2);
  });

  it("uses delayMs when Retry-After is an HTTP date", async () => {
    const executor = vi
      .fn()
      .mockResolvedValueOnce(result(429, { "retry-after": "Wed, 21 Oct 2015 07:28:00 GMT" }))
      .mockResolvedValueOnce(result(200));
    manager = new ConcurrencyManager(
      { ...baseConfig, retry429: { enabled: true, maxRetries: 3, delayMs: 1000 } },
      executor
    );

    const pending = manager.submit(createMockTask("retry-after-date"));
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(999);
    await flushMicrotasks();
    expect(executor).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const done = await pending;
    expect(done.statusCode).toBe(200);
    expect(executor).toHaveBeenCalledTimes(2);
  });

  it("returns 499 after the retry wait if the task was cancelled", async () => {
    const executor = vi.fn().mockResolvedValue(result(429));
    manager = new ConcurrencyManager(
      { ...baseConfig, retry429: { enabled: true, maxRetries: 3, delayMs: 1000 } },
      executor
    );

    const task = createMockTask("cancel-during-wait");
    const pending = manager.submit(task);
    await flushMicrotasks();
    expect(executor).toHaveBeenCalledTimes(1);

    manager.cancelTask(task.id, "Client disconnected");
    await vi.advanceTimersByTimeAsync(1000);
    const done = await pending;
    expect(done.statusCode).toBe(499);
    expect(executor).toHaveBeenCalledTimes(1);
  });

  it("does not retry when retry429 is disabled", async () => {
    const executor = vi.fn().mockResolvedValue(result(429));
    manager = new ConcurrencyManager(
      { ...baseConfig, retry429: { enabled: false, maxRetries: 3, delayMs: 1000 } },
      executor
    );

    const done = await manager.submit(createMockTask("no-retry"));
    expect(done.statusCode).toBe(429);
    expect(executor).toHaveBeenCalledTimes(1);
  });
});

describe("interruptible rate limit wait", () => {
  it("cancels a sleeping retry and immediately runs the next queued request", async () => {
    vi.useFakeTimers();
    try {
      const executor = vi
        .fn()
        .mockResolvedValueOnce(result(429, { "retry-after": "60" }))
        .mockResolvedValue(result(200));
      const manager = new ConcurrencyManager(
        { enabled: true, maxWorkers: 1, retry429: { enabled: true, maxRetries: 1, delayMs: 1 } },
        executor
      );
      const a = manager.submit(createMockTask("a"));
      await flushMicrotasks();
      const b = manager.submit(createMockTask("b"));
      manager.cancelTask("a", "cancelled");
      await flushMicrotasks();
      expect(executor).toHaveBeenCalledTimes(2);
      expect((await a).statusCode).toBe(499);
      expect((await b).statusCode).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
});
