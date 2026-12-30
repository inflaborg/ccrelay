/* eslint-disable @typescript-eslint/naming-convention */
import * as http from "http";
import type { AddressInfo } from "net";
import { PassThrough } from "stream";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { ProxyExecutor } from "@/server/proxy/executor";
import { ResponseLogger } from "@/server/responseLogger";
import type { LogDatabase } from "@/database";
import type { RequestTask } from "@/types";

const RESPONSES_JSON = {
  id: "resp_1",
  object: "response",
  created_at: 1,
  model: "upstream-model",
  status: "completed",
  output: [
    {
      type: "message",
      id: "msg_1",
      role: "assistant",
      status: "completed",
      content: [{ type: "output_text", text: "hello", annotations: [] }],
    },
  ],
  usage: { input_tokens: 5, output_tokens: 1, total_tokens: 6 },
};

function mockClientResponse(): http.ServerResponse & { written: string } {
  const pt = new PassThrough();
  const chunks: string[] = [];
  pt.on("data", (c: Buffer) => {
    chunks.push(c.toString());
  });
  const mock = pt as unknown as http.ServerResponse & { written: string };
  Object.defineProperty(mock, "written", { get: () => chunks.join(""), configurable: true });
  Object.defineProperty(mock, "writableEnded", { value: false, writable: true });
  mock.writeHead = () => mock;
  return mock;
}

describe("ProxyExecutor Responses passthrough for providerType openai", () => {
  let mockUpstream: http.Server;
  let upstreamBaseUrl: string;
  let upstreamSse = false;

  const RESPONSES_SSE =
    `event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: "hello" })}\n\n` +
    `event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response: RESPONSES_JSON })}\n\n`;

  beforeEach(async () => {
    upstreamSse = false;
    mockUpstream = http.createServer((_req, res) => {
      if (upstreamSse) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(RESPONSES_SSE);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(RESPONSES_JSON));
    });
    await new Promise<void>(resolve => mockUpstream.listen(0, "127.0.0.1", () => resolve()));
    upstreamBaseUrl = `http://127.0.0.1:${(mockUpstream.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      mockUpstream.close(err => (err ? reject(err) : resolve()));
    });
  });

  async function executeResponses(
    stream: boolean
  ): Promise<{ result: Awaited<ReturnType<ProxyExecutor["execute"]>>; written: string }> {
    const clientRes = mockClientResponse();
    const task: RequestTask = {
      id: "resp-pass",
      clientId: "resp-pass",
      method: "POST",
      targetUrl: `${upstreamBaseUrl}/v1/responses`,
      headers: { "content-type": "application/json" },
      body: Buffer.from(JSON.stringify({ model: "m", input: "hi", stream })),
      provider: {
        id: "test-openai",
        name: "Test",
        baseUrl: upstreamBaseUrl,
        mode: "inject",
        providerType: "openai",
        headers: {},
      },
      inboundPath: "/openai/responses",
      requestPath: "/v1/responses",
      isOpenAIProvider: true,
      clientSurface: "openai_responses",
      ...(stream ? { responsesStreamRequested: true } : {}),
      originalModel: "m",
      res: clientRes,
      createdAt: Date.now(),
    };
    const db = { enabled: false } as unknown as LogDatabase;
    const result = await new ProxyExecutor(new ResponseLogger(db)).execute(task);
    return { result, written: clientRes.written };
  }

  it("returns a non-stream Responses JSON reply unchanged", async () => {
    const { result } = await executeResponses(false);

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(String(result.body)) as Record<string, unknown>;
    expect(body.object).toBe("response");
    expect(body.output).toEqual(RESPONSES_JSON.output);
  });

  it("relays a Responses SSE stream unchanged", async () => {
    upstreamSse = true;
    const { result, written } = await executeResponses(true);

    expect(result.statusCode).toBe(200);
    expect(written).toContain("response.output_text.delta");
    expect(written).toContain("response.completed");
    expect(written).not.toContain("response.created");
  });
});
