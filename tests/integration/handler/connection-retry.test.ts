/* eslint-disable @typescript-eslint/naming-convention -- HTTP headers */
import * as http from "http";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it } from "vitest";
import {
  MockProvider,
  anthropicBody,
  postJson,
  startRealServer,
  type RealServer,
} from "../fixtures";

describe("Integration: connection retry", () => {
  let mock: MockProvider | undefined;
  let server: RealServer | undefined;
  let upstream: http.Server | undefined;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = undefined;
    }
    if (mock) {
      await mock.stop();
      mock = undefined;
    }
    if (upstream) {
      upstream.closeAllConnections();
      await new Promise<void>(resolve => upstream!.close(() => resolve()));
      upstream = undefined;
    }
  });

  async function startAgainst(baseUrl: string): Promise<RealServer> {
    return startRealServer({
      defaultProvider: "glm",
      providers: { glm: { baseUrl, models: ["test-model"] } },
      concurrency: { enabled: true, maxWorkers: 2, maxQueueSize: 10 },
    });
  }

  it("retries once after a connection drop and returns 200", async () => {
    mock = new MockProvider();
    await mock.start();
    mock.onDisconnect("/v1/messages", "POST", 1);
    mock.onPost("/v1/messages", {
      status: 200,
      body: {
        id: "msg_ok",
        type: "message",
        role: "assistant",
        content: [{ type: "text", text: "ok" }],
        model: "test-model",
      },
    });
    server = await startAgainst(mock.baseUrl);

    const res = await postJson(server.baseUrl, "/v1/messages", anthropicBody());
    expect(res.status).toBe(200);
    expect(mock.getReceivedRequestCount()).toBe(2);
  });

  it("retries only once when the upstream keeps dropping the connection", async () => {
    mock = new MockProvider();
    await mock.start();
    mock.onDisconnect("/v1/messages", "POST", 10);
    server = await startAgainst(mock.baseUrl);

    const res = await postJson(server.baseUrl, "/v1/messages", anthropicBody());
    expect(res.status).toBe(503);
    expect(mock.getReceivedRequestCount()).toBe(2);
  });

  it("does not retry after response headers have been received", async () => {
    let hits = 0;
    let upstreamRes: http.ServerResponse | undefined;
    upstream = http.createServer((_req, res) => {
      hits += 1;
      upstreamRes = res;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.flushHeaders();
      res.write('event: message_start\ndata: {"type":"message_start"}\n\n');
    });
    await new Promise<void>(resolve => upstream!.listen(0, "127.0.0.1", () => resolve()));
    const addr = upstream.address() as AddressInfo;
    server = await startAgainst(`http://127.0.0.1:${addr.port}`);

    const clientRes = await fetch(`${server.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ ...anthropicBody(), stream: true }),
    });
    expect(clientRes.status).toBe(200);
    expect(hits).toBe(1);

    upstreamRes!.socket?.destroy();
    await clientRes.text().catch(() => undefined);
    expect(hits).toBe(1);
  });
});
