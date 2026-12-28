import { afterEach, describe, expect, it } from "vitest";
import {
  MockProvider,
  anthropicBody,
  errorMessage,
  postJson,
  startRealServer,
  unusedBaseUrl,
  type RealServer,
} from "../fixtures";

describe("Integration: Connection failure", () => {
  let server: RealServer | undefined;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = undefined;
    }
  });

  async function start(baseUrl: string, queued: boolean): Promise<RealServer> {
    return startRealServer({
      defaultProvider: "glm",
      providers: { glm: { baseUrl, models: ["test-model"] } },
      concurrency: queued
        ? { enabled: true, maxWorkers: 2, maxQueueSize: 10 }
        : { enabled: false, maxWorkers: 3 },
    });
  }

  it.each([
    [true, 503],
    [false, 502],
  ] as const)(
    "returns %s mapped status %s when the upstream refuses the connection",
    async (queued, status) => {
      server = await start(await unusedBaseUrl(), queued);
      const res = await postJson(server.baseUrl, "/v1/messages", anthropicBody());
      expect(res.status).toBe(status);
      expect(errorMessage(res.body)).toContain("Proxy error:");
    }
  );

  it.each([
    [true, 503],
    [false, 502],
  ] as const)("returns %s mapped status %s when DNS lookup fails", async (queued, status) => {
    server = await start("http://ccrelay-test.invalid", queued);
    const res = await postJson(server.baseUrl, "/v1/messages", anthropicBody());
    expect(res.status).toBe(status);
    expect(errorMessage(res.body)).toContain("Proxy error:");
  });

  it("releases workers after repeated connection failures", async () => {
    server = await start(await unusedBaseUrl(), true);
    for (let i = 0; i < 3; i++) {
      const res = await postJson(server.baseUrl, "/v1/messages", anthropicBody(String(i)));
      expect(res.status).toBe(503);
    }
    await server.waitForIdle();
    expect(server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(0);
  });

  it("does not deadlock when several connection failures run together", async () => {
    server = await start(await unusedBaseUrl(), true);
    const results = await Promise.all(
      Array.from({ length: 3 }, (_, i) =>
        postJson(server!.baseUrl, "/v1/messages", anthropicBody(String(i)))
      )
    );
    for (const result of results) {
      expect(result.status).toBe(503);
    }
    await server.waitForIdle();
    expect(server.queue.getDefaultQueue()?.getStats().activeWorkers).toBe(0);
  });

  it("continues after a mix of successes and connection failures", async () => {
    const dead = await unusedBaseUrl();
    server = await startRealServer({
      defaultProvider: "glm",
      providers: { glm: { baseUrl: dead, models: ["test-model"] } },
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 10 },
    });
    const failed = await postJson(server.baseUrl, "/v1/messages", anthropicBody("fail"));
    expect(failed.status).toBe(503);
    await server.close();

    const mock = new MockProvider();
    await mock.start();
    mock.onPost("/v1/messages", {
      status: 200,
      body: { id: "msg_ok", type: "message", role: "assistant", content: [], model: "test-model" },
    });
    server = await startRealServer({
      defaultProvider: "glm",
      providers: { glm: { baseUrl: mock.baseUrl, models: ["test-model"] } },
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 10 },
    });
    const ok = await postJson(server.baseUrl, "/v1/messages", anthropicBody("ok"));
    expect(ok.status).toBe(200);
    await mock.stop();
  });
});
