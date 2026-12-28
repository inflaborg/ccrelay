/* eslint-disable @typescript-eslint/naming-convention */
import * as http from "http";
import type { AddressInfo } from "net";
import { PassThrough } from "stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProxyExecutor } from "@/server/proxy/executor";
import { ResponseLogger } from "@/server/responseLogger";
import type { LogDatabase } from "@/database";
import type { Provider, RequestTask } from "@/types";

function mockClientResponse(): http.ServerResponse {
  const pt = new PassThrough();
  const mock = pt as unknown as http.ServerResponse;
  mock.writeHead = () => mock;
  mock.getHeader = () => undefined;
  return mock;
}

describe("ProxyExecutor abortController", () => {
  let upstream: http.Server | null = null;

  afterEach(async () => {
    if (upstream) {
      upstream.closeAllConnections();
      await new Promise<void>(resolve => upstream!.close(() => resolve()));
      upstream = null;
    }
  });

  it("sets abortController during execution and abort disconnects upstream", async () => {
    let upstreamClosed = false;
    upstream = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      // Keep the response open until the client aborts.
    });
    upstream.on("connection", socket => {
      socket.on("close", () => {
        upstreamClosed = true;
      });
    });
    await new Promise<void>(resolve => upstream!.listen(0, "127.0.0.1", () => resolve()));
    const addr = upstream.address() as AddressInfo;

    const db = { enabled: false } as unknown as LogDatabase;
    const executor = new ProxyExecutor(new ResponseLogger(db));
    const provider: Provider = {
      id: "hang",
      name: "Hang",
      baseUrl: `http://127.0.0.1:${addr.port}`,
      mode: "inject",
      providerType: "anthropic",
    };
    const task: RequestTask = {
      id: "abort-1",
      clientId: "abort-1",
      method: "POST",
      targetUrl: `${provider.baseUrl}/v1/messages`,
      headers: { "content-type": "application/json" },
      body: Buffer.from("{}"),
      provider,
      inboundPath: "/v1/messages",
      requestPath: "/v1/messages",
      isOpenAIProvider: false,
      clientSurface: "anthropic",
      originalModel: "test-model",
      res: mockClientResponse(),
      createdAt: Date.now(),
    };

    const pending = executor.execute(task);
    await vi.waitFor(() => {
      expect(task.abortController).toBeDefined();
    });
    task.abortController!.abort();
    const result = await pending;
    expect(result.statusCode).toBe(499);
    await vi.waitFor(() => {
      expect(upstreamClosed).toBe(true);
    });
  });
});
