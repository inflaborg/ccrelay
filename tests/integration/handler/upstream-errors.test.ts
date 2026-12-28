/* eslint-disable @typescript-eslint/naming-convention -- HTTP Retry-After header */
import { afterEach, describe, expect, it } from "vitest";
import {
  MockProvider,
  postJson,
  anthropicBody,
  startRealServer,
  type RealServer,
} from "../fixtures";

describe("Integration: Upstream error passthrough", () => {
  let mock: MockProvider | undefined;
  let server: RealServer | undefined;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = undefined;
    }
    if (mock) {
      await mock.stop();
      mock = undefined;
    }
  });

  async function start(status: number, body: unknown, headers?: Record<string, string>) {
    mock = new MockProvider();
    await mock.start();
    mock.onPost("/v1/messages", { status, body, headers });
    server = await startRealServer({
      defaultProvider: "glm",
      providers: { glm: { baseUrl: mock.baseUrl, models: ["test-model"] } },
      concurrency: {
        enabled: true,
        maxWorkers: 2,
        maxQueueSize: 10,
        retry429: { enabled: false, maxRetries: 3, delayMs: 1000 },
      },
    });
  }

  it.each([
    [500, { error: { type: "internal_error", message: "boom" } }],
    [502, { error: { type: "bad_gateway", message: "upstream" } }],
    [400, { error: { type: "invalid_request", message: "bad" } }],
  ] as const)("passes through upstream %s without retrying", async (status, body) => {
    await start(status, body);
    const res = await postJson(server!.baseUrl, "/v1/messages", anthropicBody());
    expect(res.status).toBe(status);
    expect(res.body).toEqual(body);
    expect(mock!.getReceivedRequestCount()).toBe(1);
  });

  it("passes through 429 and Retry-After when retry429 is disabled", async () => {
    await start(
      429,
      { error: { type: "rate_limit", message: "slow down" } },
      { "retry-after": "2" }
    );
    const res = await postJson(server!.baseUrl, "/v1/messages", anthropicBody());
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("2");
    expect(mock!.getReceivedRequestCount()).toBe(1);
  });

  it("accepts the next request after an upstream error", async () => {
    mock = new MockProvider();
    await mock.start();
    let calls = 0;
    mock.onPostDynamic("/v1/messages", () => {
      calls += 1;
      if (calls === 1) {
        return { status: 500, body: { error: "fail" } };
      }
      return {
        status: 200,
        body: {
          id: "msg_ok",
          type: "message",
          role: "assistant",
          content: [],
          model: "test-model",
        },
      };
    });
    server = await startRealServer({
      defaultProvider: "glm",
      providers: { glm: { baseUrl: mock.baseUrl, models: ["test-model"] } },
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 10 },
    });

    const failed = await postJson(server.baseUrl, "/v1/messages", anthropicBody("one"));
    expect(failed.status).toBe(500);
    const ok = await postJson(server.baseUrl, "/v1/messages", anthropicBody("two"));
    expect(ok.status).toBe(200);
  });
});
