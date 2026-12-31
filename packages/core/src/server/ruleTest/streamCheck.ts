/**
 * Stream a candidate through the real proxy executor without persisting logs.
 */

import { LogDatabase } from "../../database";
import { ResponseLogger } from "../responseLogger";
import { ProxyExecutor } from "../proxy/executor";
import { BodyProcessor } from "../request/bodyProcessor";
import type { RoutingContext } from "../request/context";
import type { Provider, RequestTask } from "../../types";
import { asServerResponse, MemoryClientResponse } from "./memoryResponse";
import { judgeStreamClientBody } from "./cases";
import type { JudgeResult } from "./cases";

const bodyProcessor = new BodyProcessor();

export async function runStreamCheck(input: {
  provider: Provider;
  routing: RoutingContext;
  inboundBody: Buffer;
  timeoutMs: number;
  signal: AbortSignal;
}): Promise<JudgeResult> {
  const database = new LogDatabase();
  const logger = new ResponseLogger(database);
  const executor = new ProxyExecutor(logger);
  executor.setUpstreamTimeoutProvider(() => input.timeoutMs);

  const processed = bodyProcessor.process(input.inboundBody, input.routing, false);
  if (processed.toolError) {
    return { status: "unsupported", reason: "tools_need_responses" };
  }
  const clientRes = new MemoryClientResponse();
  const abort = new AbortController();
  const onAbort = (): void => abort.abort();
  input.signal.addEventListener("abort", onAbort);

  const task: RequestTask = {
    id: `rule-test-stream-${Date.now()}`,
    method: "POST",
    targetUrl: input.routing.targetUrl,
    headers: input.routing.headers,
    body: processed.body,
    provider: input.provider,
    inboundPath: input.routing.path,
    requestPath: input.routing.targetPath,
    isOpenAIProvider: input.routing.isOpenAIProvider,
    clientSurface: input.routing.clientSurface,
    originalModel: processed.originalModel,
    clientId: `rule-test-stream-${Date.now()}`,
    createdAt: Date.now(),
    streamRequested: processed.streamRequested,
    responsesStreamRequested: processed.responsesStreamRequested,
    originalResponsesEcho: processed.originalResponsesEcho,
    hasHostedWebSearch: processed.hasHostedWebSearch,
    upstreamResponseFormat: processed.upstreamResponseFormat,
    upstreamWire: processed.upstreamWire,
    res: asServerResponse(clientRes),
    abortController: abort,
    timeout: input.timeoutMs,
  };

  try {
    const result = await executor.execute(task);
    if (input.signal.aborted) {
      return { status: "inconclusive", reason: "cancelled" };
    }
    if (result.statusCode === 429 || result.statusCode >= 500) {
      return { status: "inconclusive", reason: "upstream_error" };
    }
    if (result.statusCode === 400 || result.statusCode === 422) {
      return { status: "fail", reason: "upstream_rejected" };
    }
    const body =
      clientRes.bodyText() ||
      (typeof result.body === "string"
        ? result.body
        : result.body
          ? result.body.toString("utf-8")
          : "");
    return judgeStreamClientBody(body, input.provider.providerType);
  } catch {
    if (input.signal.aborted) {
      return { status: "inconclusive", reason: "cancelled" };
    }
    return { status: "inconclusive", reason: "timeout" };
  } finally {
    input.signal.removeEventListener("abort", onAbort);
  }
}
