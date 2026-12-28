/**
 * Shared setup for real-harness integration tests.
 */

/* eslint-disable @typescript-eslint/naming-convention -- HTTP headers and Anthropic usage fields */

import * as net from "net";
import { expect, vi } from "vitest";
import type { ConcurrencyConfigInput } from "@/types";
import { MockProvider } from "./mock-provider";
import {
  anthropicBody,
  postJson,
  startRealServer,
  type RealServer,
  type RealServerOptions,
} from "./real-server";

export const OK_MESSAGE = {
  id: "msg_ok",
  type: "message",
  role: "assistant",
  content: [{ type: "text", text: "ok" }],
  model: "test-model",
  usage: { input_tokens: 1, output_tokens: 1 },
};

export interface ItEnv {
  mock: MockProvider;
  server: RealServer;
}

export async function startItEnv(options: {
  concurrency?: ConcurrencyConfigInput;
  delay?: number;
  hang?: boolean;
  baseUrl?: string;
  forward?: RealServerOptions["forward"];
}): Promise<ItEnv> {
  const mock = new MockProvider();
  await mock.start();
  if (options.hang) {
    mock.onHanging("/v1/messages", "POST");
  } else {
    mock.onPost("/v1/messages", {
      status: 200,
      body: OK_MESSAGE,
      delay: options.delay,
    });
  }
  const server = await startRealServer({
    defaultProvider: "glm",
    providers: {
      glm: { baseUrl: options.baseUrl ?? mock.baseUrl, models: ["test-model"] },
    },
    concurrency: options.concurrency ?? { enabled: true, maxWorkers: 2, maxQueueSize: 10 },
    forward: options.forward,
  });
  return { mock, server };
}

export async function stopItEnv(env: ItEnv | undefined): Promise<void> {
  if (!env) {
    return;
  }
  await env.server.close();
  await env.mock.stop();
}

export async function postMessages(
  server: RealServer,
  content = "hi"
): Promise<{ status: number; body: unknown }> {
  return postJson(server.baseUrl, "/v1/messages", anthropicBody(content));
}

export function startAbortablePost(
  baseUrl: string,
  reqPath: string,
  body: unknown
): { abort: () => void; done: Promise<unknown> } {
  const controller = new AbortController();
  const done = fetch(`${baseUrl}${reqPath}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: controller.signal,
  }).catch((err: unknown) => err);
  return { abort: () => controller.abort(), done };
}

export async function unusedBaseUrl(): Promise<string> {
  const port = await new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const chosen = typeof addr === "object" && addr ? addr.port : 0;
      server.close(err => (err ? reject(err) : resolve(chosen)));
    });
    server.on("error", reject);
  });
  return `http://127.0.0.1:${port}`;
}

export function errorMessage(body: unknown): string {
  if (body && typeof body === "object" && "error" in body) {
    return String(body.error);
  }
  return "";
}

export async function waitForPending(mock: MockProvider, count: number): Promise<void> {
  await vi.waitFor(() => {
    expect(mock.getPendingRequests().length).toBeGreaterThanOrEqual(count);
  });
}
