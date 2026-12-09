/* eslint-disable @typescript-eslint/naming-convention */
import * as http from "http";
import type { AddressInfo } from "net";
import { PassThrough } from "stream";
import { describe, it, expect, afterEach } from "vitest";
import { ProxyExecutor } from "@/server/proxy/executor";
import { ResponseLogger } from "@/server/responseLogger";
import type { LogDatabase } from "@/database";
import type { Provider, RequestTask } from "@/types";

type MockClientRes = http.ServerResponse & { written: string; ended: boolean };

function mockClientResponse(): MockClientRes {
  const pt = new PassThrough();
  const chunks: string[] = [];
  pt.on("data", (c: Buffer) => {
    chunks.push(c.toString());
  });
  const mock = pt as unknown as MockClientRes;
  const headers: Record<string, unknown> = {};
  let headersSent = false;
  let ended = false;
  Object.defineProperty(mock, "written", { get: () => chunks.join(""), configurable: true });
  Object.defineProperty(mock, "ended", { get: () => ended, configurable: true });
  Object.defineProperty(mock, "headersSent", { get: () => headersSent, configurable: true });
  Object.defineProperty(mock, "writableEnded", { get: () => ended, configurable: true });
  Object.defineProperty(mock, "writableFinished", { get: () => ended, configurable: true });
  mock.writeHead = ((_status: number, h?: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(h ?? {})) {
      headers[k.toLowerCase()] = v;
    }
    headersSent = true;
    return mock;
  }) as unknown as typeof mock.writeHead;
  mock.getHeader = ((name: string) => headers[name.toLowerCase()]) as typeof mock.getHeader;
  const origEnd = pt.end.bind(pt);
  mock.end = ((...args: unknown[]) => {
    ended = true;
    return (origEnd as (...a: unknown[]) => unknown)(...args);
  }) as typeof mock.end;
  return mock;
}

describe("ProxyExecutor upstream terminal settle", () => {
  let upstream: http.Server | null = null;
  const openSockets = new Set<import("net").Socket>();

  afterEach(async () => {
    for (const s of openSockets) {
      s.destroy();
    }
    openSockets.clear();
    if (upstream) {
      await new Promise<void>(resolve => upstream!.close(() => resolve()));
      upstream = null;
    }
  });

  async function startUpstream(handler: http.RequestListener): Promise<string> {
    upstream = http.createServer(handler);
    upstream.on("connection", s => {
      openSockets.add(s);
      s.on("close", () => openSockets.delete(s));
    });
    await new Promise<void>(resolve => upstream!.listen(0, "127.0.0.1", () => resolve()));
    const addr = upstream.address() as AddressInfo;
    return `http://127.0.0.1:${addr.port}`;
  }

  function buildTask(baseUrl: string, res: http.ServerResponse): RequestTask {
    const provider: Provider = {
      id: "abort-upstream",
      name: "Abort",
      baseUrl,
      mode: "inject",
      providerType: "anthropic",
      headers: {},
    };
    return {
      id: "terminal-settle",
      clientId: "terminal-settle",
      method: "POST",
      targetUrl: `${baseUrl}/v1/messages`,
      headers: { "content-type": "application/json" },
      body: Buffer.from(JSON.stringify({ model: "m", messages: [], stream: true })),
      provider,
      inboundPath: "/v1/messages",
      requestPath: "/v1/messages",
      isOpenAIProvider: false,
      clientSurface: "anthropic",
      originalModel: "claude-sonnet",
      res,
      createdAt: Date.now(),
    };
  }

  function executor(): ProxyExecutor {
    const db = { enabled: false } as unknown as LogDatabase;
    const ex = new ProxyExecutor(new ResponseLogger(db));
    ex.setUpstreamTimeoutProvider(() => 0);
    return ex;
  }

  async function expectSettles(
    run: () => Promise<import("@/types").ProxyResult>
  ): Promise<import("@/types").ProxyResult> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      run(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("executor promise did not settle after upstream destroy")),
          2000
        );
      }),
    ]);
    if (timer) {
      clearTimeout(timer);
    }
    return result;
  }

  async function waitFor(predicate: () => boolean): Promise<void> {
    const started = Date.now();
    while (!predicate()) {
      if (Date.now() - started > 2000) {
        throw new Error("timed out waiting for upstream bytes");
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }

  it("resolves when an SSE upstream is destroyed mid-stream", async () => {
    let upstreamRes: http.ServerResponse | undefined;
    const baseUrl = await startUpstream((_req, res) => {
      upstreamRes = res;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("event: message_start\ndata: {}\n\n");
    });
    const clientRes = mockClientResponse();
    const pending = executor().execute(buildTask(baseUrl, clientRes));
    await waitFor(() => clientRes.written.includes("message_start"));
    upstreamRes!.destroy();
    const result = await expectSettles(() => pending);

    expect([499, 502]).toContain(result.statusCode);
    expect(result.streamCompleted).toBe(false);
    expect(result.errorMessage).toBeTruthy();
  });

  it("resolves when a buffered upstream is destroyed mid-body", async () => {
    let upstreamRes: http.ServerResponse | undefined;
    let headersWritten = false;
    const baseUrl = await startUpstream((_req, res) => {
      upstreamRes = res;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"ok":');
      headersWritten = true;
    });
    const clientRes = mockClientResponse();
    const pending = executor().execute(buildTask(baseUrl, clientRes));
    await waitFor(() => headersWritten);
    // Let the client parse the headers so this is a mid-body break, not a connect failure.
    await new Promise(resolve => setTimeout(resolve, 30));
    upstreamRes!.destroy();
    const result = await expectSettles(() => pending);

    expect(result.statusCode).toBe(502);
    expect(result.errorMessage).toContain("Upstream stream error");
    if (!result.streamed && result.body) {
      const body = JSON.parse(String(result.body)) as { type: string; error: { message: string } };
      expect(body.type).toBe("error");
      expect(body.error.message).toContain("Upstream stream error");
    }
  });

  it("still resolves a completed JSON response as 200", async () => {
    const baseUrl = await startUpstream((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    const clientRes = mockClientResponse();
    const result = await expectSettles(() => executor().execute(buildTask(baseUrl, clientRes)));
    expect(result.statusCode).toBe(200);
  });
});
