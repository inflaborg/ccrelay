import { afterEach, describe, expect, it } from "vitest";
import {
  MockProvider,
  anthropicBody,
  postJson,
  startRealServer,
  type RealServer,
} from "../fixtures";

describe("Integration: retry429", () => {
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

  it("returns only the final 200 after an upstream 429", async () => {
    mock = new MockProvider();
    await mock.start();
    let calls = 0;
    mock.onPostDynamic("/v1/messages", () => {
      calls += 1;
      if (calls === 1) {
        return { status: 429, body: { error: { type: "rate_limit", message: "slow down" } } };
      }
      return {
        status: 200,
        body: {
          id: "msg_ok",
          type: "message",
          role: "assistant",
          content: [{ type: "text", text: "ok" }],
          model: "test-model",
        },
      };
    });
    server = await startRealServer({
      defaultProvider: "glm",
      providers: { glm: { baseUrl: mock.baseUrl, models: ["test-model"] } },
      concurrency: {
        enabled: true,
        maxWorkers: 2,
        maxQueueSize: 10,
        retry429: { enabled: true, maxRetries: 2, delayMs: 50 },
      },
    });

    const res = await postJson(server.baseUrl, "/v1/messages", anthropicBody());
    expect(res.status).toBe(200);
    expect(mock.getReceivedRequestCount()).toBe(2);
  });
});
