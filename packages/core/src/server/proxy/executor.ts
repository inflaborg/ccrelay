/**
 * Proxy executor - handles the actual HTTP request execution
 */

/* eslint-disable @typescript-eslint/naming-convention */
// HTTP headers use hyphenated names (Content-Type, etc.)

import * as http from "http";
import * as https from "https";
import * as url from "url";
import { ScopedLogger } from "../../utils/logger";
import { googleGenerationModel, isGoogleAIPlatform } from "../../shared/googleAIPlatform";
import {
  asChatResponse,
  type UpstreamResponse,
} from "../../converter/adapters/google-ai-platform/response";
import { maskHeadersForLog } from "../headerMask";
import { providerHasConfigurableModelMap } from "../../utils/model-map";
import {
  convertAnthropicResponseToOpenAI,
  convertChatCompletionToResponses,
  formatOpenAIResponsesSse,
  formatOpenAIChatCompletionsSse,
  formatAnthropicMessageSse,
  formatAnthropicSseError,
  formatOpenAIChatSseError,
  formatOpenAIResponsesSseError,
  extractUpstreamSseError,
  convertOpenAIModelsToAnthropic,
  convertAnthropicModelsToOpenAI,
  convertOpenAISingleModelToAnthropic,
  convertAnthropicSingleModelToOpenAI,
  isAnthropicModelsListJson,
  isAnthropicModelInfoJson,
  isModelsListUpstreamPath,
  isModelDetailUpstreamPath,
  extractModelIdFromDetailPath,
  isOpenAIModelsListJson,
  isOpenAIModelEntryJson,
  synthesizeCustomModelsListBody,
  synthesizeCustomModelDetailBody,
  synthesizeModelNotFoundBody,
  readUseModelAliasFromHeaders,
  isOpenAIType,
  createStreamingState,
  processStreamingChunk,
  createSseLineBuffer,
  isAnthropicMessageResponse,
  createAnthropicToOpenAISseState,
  createAnthropicSseEnvelopeBuffer,
  processAnthropicStreamEnvelope,
  flushAnthropicToOpenAISseFinal,
  createOpenAIChatToAnthropicSseState,
  processOpenAIChatSseChunkToAnthropic,
  flushOpenAIChatToAnthropicSse,
  createResponsesToChatSseState,
  processResponsesSsePayloadToChat,
  flushResponsesSseToChat,
} from "../../converter";
import { clientWireOf, defaultUpstreamWire } from "../request/upstreamWire";
import type { UpstreamWire } from "../request/upstreamWire";
import {
  applyAnthropicSseRowsPlatformTransform,
  matchAnthropicSseRule,
  parseAnthropicSseRows,
  serializeAnthropicSseRows,
  platformBuffersChatContentForToolParse,
  platformMatchOptions,
  platformRequiresBufferedChatResponse,
} from "../../converter/platform-transforms";
import type { ApiSurface } from "../../types";
import {
  convertBufferedChatToAnthropic,
  convertBufferedChatToResponses,
  convertBufferedResponsesToAnthropic,
  convertBufferedResponsesToChat,
} from "./responseConversion";
import { DEFAULT_UPSTREAM_TIMEOUT_SECONDS } from "../../config/defaults";
import type { RequestTask, ProxyResult } from "../../types";
import type { ResponseLogger } from "../responseLogger";
import type { LogResponseTiming } from "../../database/types";
import type { ModelCatalog } from "../smartRouting/modelCatalog";
import { applyClientCorsHeaders, isUpstreamCorsHeaderName } from "../httpAccessGate";
import {
  synthesizeSmartRoutingModelsListBody,
  synthesizeSmartRoutingModelDetailBody,
  extractSmartRoutingDetailSuffix,
  decodeSmartRoutingModelDetailId,
} from "../smartRouting/synthesizeModels";

const log = new ScopedLogger("ProxyExecutor");

function resolvedUpstreamProtocol(task: RequestTask): UpstreamWire {
  if (
    task.upstreamWire === "anthropic" ||
    task.upstreamWire === "chat" ||
    task.upstreamWire === "responses"
  ) {
    return task.upstreamWire;
  }
  return defaultUpstreamWire(task.provider.providerType, clientWireOf(task.clientSurface));
}

function filterCatalogEntriesForApiKey<T extends { providerId: string }>(
  entries: T[],
  allowedProviders: string[] | undefined
): T[] {
  if (allowedProviders === undefined) {
    return entries;
  }
  const allowed = new Set(allowedProviders);
  return entries.filter(entry => allowed.has(entry.providerId));
}

/** Replace Content-Type and drop hop-by-hop / body-size headers for synthesized Responses API SSE. */
function headersForResponsesSse(
  base: Record<string, string | string[]>
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
  };
  for (const [k, v] of Object.entries(base)) {
    const kl = k.toLowerCase();
    if (
      kl === "content-type" ||
      kl === "content-length" ||
      kl === "content-encoding" ||
      kl === "transfer-encoding" ||
      kl === "cache-control" ||
      isUpstreamCorsHeaderName(kl)
    ) {
      continue;
    }
    out[k] = v;
  }
  // writeHead replaces earlier setCorsHeaders — keep browser/Electron Chat readable.
  applyClientCorsHeaders(out);
  return out;
}

/** Upstream headers with Content-Type forced to JSON (the upstream may have answered with SSE). */
function headersForJsonBody(
  base: Record<string, string | string[]>
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(base)) {
    if (k.toLowerCase() !== "content-type") {
      out[k] = v;
    }
  }
  out["content-type"] = "application/json";
  return out;
}

// Headers to exclude when forwarding response
const EXCLUDED_HEADERS = new Set([
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "access-control-allow-origin",
  "access-control-allow-methods",
  "access-control-allow-headers",
  "access-control-allow-credentials",
  "access-control-expose-headers",
  "access-control-max-age",
]);

// Retryable error codes
const RETRYABLE_CODES = ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT"];

/**
 * Dedicated upstream agents avoid Node/Electron globalAgent defaults (notably short idle
 * timeouts on some macOS 26 + Electron combinations) and keep long-lived LLM streams stable.
 */
const upstreamHttpProxyAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 30_000,
  timeout: 0,
});

const upstreamHttpsProxyAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30_000,
  timeout: 0,
});

/**
 * Context for tracking request execution state
 */
interface ExecutionContext {
  startTime: number;
  requestSentTime: number;
  firstByteTime: number;
  streamChunkCount: number;
  streamTotalBytes: number;
  firstChunkLogged: boolean;
  responseChunks: Buffer[];
  /** When true, mirror upstream/client response bytes for metrics or body logging. */
  captureResponse: boolean;
  originalResponseBody?: string;
  /** Masked JSON of upstream response headers, persisted on log completion. */
  responseHeadersMasked?: string;
  clientDisconnected: boolean;
  /**
   * Set true once the upstream Readable emitted `'end'` (i.e. fully delivered the response).
   * Used to disambiguate "client closed after natural completion" from "client aborted mid-stream".
   * The former is a normal 200; only the latter should be reported as 499.
   */
  upstreamEndedNaturally?: boolean;
  /**
   * Set true when the upstream SSE stream has emitted a known terminal event
   * (`response.completed`, `response.failed`, Anthropic `message_stop`, OpenAI Chat `[DONE]`,
   * top-level `event: error`). When the client closes immediately after the terminal event,
   * the upstream request gets aborted before `proxyRes 'end'` fires, but the response is
   * logically complete — should still be recorded as the upstream status, not 499.
   */
  upstreamTerminalSeen?: boolean;
  /** Chat->Responses SSE handler finished writing normally */
  streamCompleted?: boolean;
  /** Upstream socket idle timeout applied to this attempt (ms); 0 = disabled. */
  upstreamTimeoutMs: number;
  /** Set once the upstream idle timeout fired; later abort/error events must not re-resolve. */
  upstreamTimedOut?: boolean;
  /**
   * Set when a connection error scheduled a same-promise retry.
   * The response-terminal fallback must not settle over that retry.
   */
  retryPending?: boolean;
  /** Set once this attempt's promise has been resolved or rejected. */
  terminalSettled?: boolean;
}

/** Client-protocol error frame for an upstream failure after SSE headers were already sent. */
function formatClientSseError(
  surface: ApiSurface | undefined,
  status: number,
  message: string,
  code: string
): string {
  if (surface === "anthropic") {
    return formatAnthropicSseError(status, message, "api_error");
  }
  if (surface === "openai_responses") {
    return formatOpenAIResponsesSseError(status, message, code);
  }
  return formatOpenAIChatSseError(status, message, code);
}

/** Client-protocol JSON error body for an upstream failure before any response bytes were sent. */
function formatClientJsonError(
  surface: ApiSurface | undefined,
  message: string,
  code: string
): string {
  if (surface === "anthropic") {
    return JSON.stringify({ type: "error", error: { type: "api_error", message } });
  }
  return JSON.stringify({ error: { message, type: "server_error", code } });
}

/** TTFB for DB logs: only when the response was incrementally streamed (not buffered/synthetic). */
function ttfbForStreamLog(ctx: ExecutionContext, isStream: boolean): number | undefined {
  if (!isStream || ctx.firstByteTime <= 0) {
    return undefined;
  }
  return ctx.firstByteTime - ctx.startTime;
}

/** Phase timings for DB persistence (queue wait, upstream TTFB, generation, total). */
function computeTiming(
  ctx: ExecutionContext,
  task: RequestTask,
  endTime: number = Date.now()
): LogResponseTiming {
  const queueWaitMs =
    task.queuedAt !== undefined && task.startedAt !== undefined
      ? task.startedAt - task.queuedAt
      : 0;

  let upstreamTtfbMs: number | undefined;
  if (ctx.requestSentTime > 0 && ctx.firstByteTime > 0) {
    const ttfb = ctx.firstByteTime - ctx.requestSentTime;
    if (ttfb > 0) {
      upstreamTtfbMs = ttfb;
    }
  }

  let genMs: number | undefined;
  if (ctx.firstByteTime > 0) {
    const gen = endTime - ctx.firstByteTime;
    if (gen >= 0) {
      genMs = gen;
    }
  }

  const totalMs =
    task.requestReceiveStart !== undefined
      ? endTime - task.requestReceiveStart
      : endTime - ctx.startTime;

  return { queueWaitMs, upstreamTtfbMs, genMs, totalMs };
}

/** Cheap regex check for SSE terminal events across the supported protocols. */
const TERMINAL_SSE_MARKER_RE =
  /event:\s*(?:response\.completed|response\.failed|message_stop|error)\b|^data:\s*\[DONE\]/m;

function chunkContainsTerminalMarker(chunk: Buffer): boolean {
  // Decode as utf-8; SSE is text-based. A few bytes may be cut across UTF-8 boundaries
  // but terminal markers are ASCII, so substring matching is safe even on partial decode.
  return TERMINAL_SSE_MARKER_RE.test(chunk.toString("utf-8"));
}

/**
 * Proxy executor handles executing HTTP requests to upstream providers
 */
export class ProxyExecutor {
  private executeFn: ((task: RequestTask) => Promise<ProxyResult>) | null = null;
  private modelCatalog: ModelCatalog | null = null;
  private getUpstreamTimeoutMs: () => number = () => DEFAULT_UPSTREAM_TIMEOUT_SECONDS * 1000;

  constructor(private responseLogger: ResponseLogger) {}

  setModelCatalog(catalog: ModelCatalog): void {
    this.modelCatalog = catalog;
  }

  /** Read per request so config hot reload applies to the next upstream call. 0 disables. */
  setUpstreamTimeoutProvider(getter: () => number): void {
    this.getUpstreamTimeoutMs = getter;
  }

  /** Write converted SSE to the client and mirror into `ctx.responseChunks` when capture is on. */
  private writeClientStreamForLog(
    clientRes: http.ServerResponse,
    chunk: string | Buffer,
    ctx: ExecutionContext
  ): void {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf-8") : chunk;
    clientRes.write(buf);
    if (ctx.captureResponse) {
      ctx.responseChunks.push(buf);
    }
  }

  private recordUpstreamChunkForLog(
    chunk: Buffer,
    upstreamLog: Buffer[],
    ctx: ExecutionContext
  ): void {
    if (ctx.captureResponse) {
      upstreamLog.push(chunk);
    }
  }

  private upstreamLogBody(upstreamLog: Buffer[]): string | undefined {
    return upstreamLog.length > 0 ? Buffer.concat(upstreamLog).toString("utf-8") : undefined;
  }

  /**
   * Set the execute function (for retry support, called after full initialization)
   */
  setExecuteFn(fn: (task: RequestTask) => Promise<ProxyResult>): void {
    this.executeFn = fn;
  }

  /**
   * Execute a proxy request and return the result
   */
  async execute(task: RequestTask): Promise<ProxyResult> {
    const {
      method,
      targetUrl,
      headers: taskHeaders,
      body,
      provider,
      clientId,
      attempt = 1,
      res: clientRes,
    } = task;

    // Check if task was cancelled before starting
    if (task.cancelled) {
      log.info(`[${clientId}] Task cancelled before execution: ${task.cancelledReason}`);
      return {
        statusCode: 499,
        headers: {},
        error: new Error(task.cancelledReason ?? "Task cancelled"),
        errorMessage: task.cancelledReason ?? "Task cancelled",
        duration: 0,
      };
    }

    // Check if client connection is still alive
    if (clientRes && clientRes.writableEnded) {
      log.info(`[${clientId}] Client connection already closed, skipping execution`);
      return {
        statusCode: 499,
        headers: {},
        error: new Error("Client disconnected"),
        errorMessage: "Client disconnected",
        duration: 0,
      };
    }

    if (
      this.modelCatalog?.isEnabled() &&
      method === "GET" &&
      isModelsListUpstreamPath(task.requestPath)
    ) {
      await this.modelCatalog.ensureReady();
      const synthStart = Date.now();
      const useAlias = readUseModelAliasFromHeaders(taskHeaders);
      const entries = filterCatalogEntriesForApiKey(
        this.modelCatalog.getAll(),
        task.apiKeyAllowedProviders
      );
      const includeProviderPrefix = this.modelCatalog.smartRouting.catalogProviderPrefix !== false;
      const bodyText = synthesizeSmartRoutingModelsListBody({
        clientSurface: task.clientSurface,
        entries,
        useAlias,
        includeProviderPrefix,
      });
      const chunks = [Buffer.from(bodyText, "utf-8")];
      const duration = Date.now() - synthStart;
      log.info(`[${clientId}] GET /models: smartRouting catalog, models=${entries.length}`);
      this.responseLogger.logResponse(
        clientId,
        duration,
        200,
        chunks,
        undefined,
        undefined,
        undefined
      );
      return Promise.resolve({
        statusCode: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
        body: bodyText,
        duration,
        responseBodyChunks: chunks,
      });
    }

    if (
      this.modelCatalog?.isEnabled() &&
      method === "GET" &&
      isModelDetailUpstreamPath(task.requestPath)
    ) {
      await this.modelCatalog.ensureReady();
      const synthStart = Date.now();
      const suffix = extractSmartRoutingDetailSuffix(task.requestPath);
      const modelId = suffix ? decodeSmartRoutingModelDetailId(suffix) : null;
      const entries = filterCatalogEntriesForApiKey(
        this.modelCatalog.getAll(),
        task.apiKeyAllowedProviders
      );
      const detailBody =
        modelId !== null
          ? synthesizeSmartRoutingModelDetailBody({
              clientSurface: task.clientSurface,
              modelId,
              entries,
              includeProviderPrefix: this.modelCatalog.smartRouting.catalogProviderPrefix !== false,
            })
          : null;
      const duration = Date.now() - synthStart;
      if (detailBody === null) {
        const notFoundId = modelId ?? "unknown";
        const errBody = synthesizeModelNotFoundBody(task.clientSurface, notFoundId);
        const chunks = [Buffer.from(errBody, "utf-8")];
        log.info(`[${clientId}] GET /models/{id}: smartRouting not_found=${notFoundId}`);
        this.responseLogger.logResponse(
          clientId,
          duration,
          404,
          chunks,
          undefined,
          undefined,
          undefined
        );
        return Promise.resolve({
          statusCode: 404,
          headers: { "content-type": "application/json; charset=utf-8" },
          body: errBody,
          duration,
          responseBodyChunks: chunks,
        });
      }
      const chunks = [Buffer.from(detailBody, "utf-8")];
      log.info(`[${clientId}] GET /models/{id}: smartRouting model=${modelId}`);
      this.responseLogger.logResponse(
        clientId,
        duration,
        200,
        chunks,
        undefined,
        undefined,
        undefined
      );
      return Promise.resolve({
        statusCode: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
        body: detailBody,
        duration,
        responseBodyChunks: chunks,
      });
    }

    if (
      provider.useCustomModelsList &&
      method === "GET" &&
      isModelsListUpstreamPath(task.requestPath)
    ) {
      const synthStart = Date.now();
      const ids = provider.customModelsList ?? [];
      const useAlias = readUseModelAliasFromHeaders(taskHeaders);
      const body = synthesizeCustomModelsListBody({
        clientSurface: task.clientSurface,
        fullModelLines: ids,
        targetUrl,
        provider,
        useAlias,
      });
      const chunks = [Buffer.from(body, "utf-8")];
      const duration = Date.now() - synthStart;
      log.info(
        `[${clientId}] GET /models: useCustomModelsList for ${provider.id}, models=${ids.length}`
      );
      this.responseLogger.logResponse(
        clientId,
        duration,
        200,
        chunks,
        undefined,
        undefined,
        undefined
      );
      return Promise.resolve({
        statusCode: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
        body,
        duration,
        responseBodyChunks: chunks,
      });
    }

    if (
      provider.useCustomModelsList &&
      method === "GET" &&
      isModelDetailUpstreamPath(task.requestPath)
    ) {
      const synthStart = Date.now();
      const modelId = extractModelIdFromDetailPath(task.requestPath);
      const ids = provider.customModelsList ?? [];
      const useAlias = readUseModelAliasFromHeaders(taskHeaders);
      const detailBody =
        modelId !== null
          ? synthesizeCustomModelDetailBody({
              clientSurface: task.clientSurface,
              modelId,
              fullModelLines: ids,
              useAlias,
            })
          : null;
      const duration = Date.now() - synthStart;
      if (detailBody === null) {
        const notFoundId = modelId ?? "unknown";
        const errBody = synthesizeModelNotFoundBody(task.clientSurface, notFoundId);
        const chunks = [Buffer.from(errBody, "utf-8")];
        log.info(
          `[${clientId}] GET /models/{id}: useCustomModelsList for ${provider.id}, not_found=${notFoundId}`
        );
        this.responseLogger.logResponse(
          clientId,
          duration,
          404,
          chunks,
          undefined,
          undefined,
          undefined
        );
        return Promise.resolve({
          statusCode: 404,
          headers: { "content-type": "application/json; charset=utf-8" },
          body: errBody,
          duration,
          responseBodyChunks: chunks,
        });
      }
      const chunks = [Buffer.from(detailBody, "utf-8")];
      log.info(
        `[${clientId}] GET /models/{id}: useCustomModelsList for ${provider.id}, model=${modelId}`
      );
      this.responseLogger.logResponse(
        clientId,
        duration,
        200,
        chunks,
        undefined,
        undefined,
        undefined
      );
      return Promise.resolve({
        statusCode: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
        body: detailBody,
        duration,
        responseBodyChunks: chunks,
      });
    }

    const maxRetries = 2;
    const urlParsed = url.parse(targetUrl);
    const isHttps = urlParsed.protocol === "https:";
    const httpModule = isHttps ? https : http;

    // Disable compression to avoid gzip response issues when logging to database
    const requestHeaders: Record<string, string> = { ...taskHeaders };
    requestHeaders["accept-encoding"] = "identity";
    for (const k of Object.keys(requestHeaders)) {
      if (k.toLowerCase() === "x-ccrelay-model-alias") {
        delete requestHeaders[k];
      }
    }

    // Aborted on client disconnect, upstream idle timeout, or queue cancellation.
    // Stored on the task so ConcurrencyManager.cancelTask can abort the socket.
    const abortController = task.abortController ?? new AbortController();
    task.abortController = abortController;
    const abortSignal = abortController.signal;

    const options: http.RequestOptions = {
      hostname: urlParsed.hostname,
      port: urlParsed.port || (isHttps ? 443 : 80),
      path: urlParsed.path,
      method,
      headers: requestHeaders,
      signal: abortSignal,
      agent: isHttps ? upstreamHttpsProxyAgent : upstreamHttpProxyAgent,
    };

    const ctx: ExecutionContext = {
      startTime: Date.now(),
      requestSentTime: 0,
      firstByteTime: 0,
      streamChunkCount: 0,
      streamTotalBytes: 0,
      firstChunkLogged: false,
      responseChunks: [],
      captureResponse: this.responseLogger.shouldCaptureResponse(method, task.requestPath),
      originalResponseBody: undefined,
      clientDisconnected: false,
      upstreamTimeoutMs: Math.max(0, this.getUpstreamTimeoutMs()),
    };

    // Track client disconnect during streaming.
    // Node's `'close'` event fires for BOTH abnormal aborts AND natural completion (after `end()`),
    // so consult `writableFinished`/`writableEnded` to skip false positives where the response
    // was already fully written.
    const onClientDisconnect = () => {
      if (clientRes && (clientRes.writableFinished || clientRes.writableEnded)) {
        return;
      }
      ctx.clientDisconnected = true;
      log.info(`[${clientId}] Client disconnected during streaming`);
      abortController.abort();
    };

    if (clientRes) {
      clientRes.on("close", onClientDisconnect);
    }

    log.info(`[Perf:${clientId}] ExecuteRequestStart: starting upstream request to ${provider.id}`);
    log.info(
      `[${clientId}] UpstreamTarget: ${method} inbound=${task.inboundPath} requestPath=${task.requestPath} url=${targetUrl}`
    );

    return new Promise<ProxyResult>((resolve, reject) => {
      // Every handler and the request error/timeout path share one settle.
      // A late `error`/`close` must not override `end` or the idle-timeout 504.
      let settled = false;
      const settleOnce = (result: ProxyResult): void => {
        if (settled) {
          return;
        }
        settled = true;
        ctx.terminalSettled = true;
        resolve(result);
      };
      const rejectOnce = (reason: unknown): void => {
        if (settled) {
          return;
        }
        settled = true;
        ctx.terminalSettled = true;
        reject(reason instanceof Error ? reason : new Error(String(reason)));
      };

      const proxyReq = httpModule.request(options, upstream => {
        const googleModel =
          method === "POST" && isGoogleAIPlatform(provider.baseUrl)
            ? googleGenerationModel(task.requestPath)
            : undefined;
        const proxyRes = googleModel
          ? asChatResponse(upstream, provider.id, googleModel)
          : upstream;
        this.attachUpstreamTerminalFallback(proxyRes, task, ctx, () => settled, settleOnce);
        this.handleResponse(
          proxyRes,
          task,
          ctx,
          options,
          onClientDisconnect,
          abortController,
          abortSignal,
          attempt,
          maxRetries,
          settleOnce,
          rejectOnce
        );
      });

      this.setupErrorHandlers(
        proxyReq,
        task,
        ctx,
        onClientDisconnect,
        abortController,
        abortSignal,
        attempt,
        maxRetries,
        settleOnce,
        rejectOnce
      );

      // Always set explicitly: some runtimes (e.g. Electron) inherit a ~5s socket default, far
      // below LLM time-to-first-byte. Socket idle covers both TTFB and mid-stream stalls.
      proxyReq.setTimeout(ctx.upstreamTimeoutMs);

      if (body) {
        proxyReq.write(body);
        log.info(`[Perf:${clientId}] RequestBodySent: ${body.length} bytes to upstream`);
      }

      proxyReq.end();
      ctx.requestSentTime = Date.now();
      log.info(
        `[Perf:${clientId}] RequestSent: setup time ${ctx.requestSentTime - ctx.startTime}ms, waiting for upstream...`
      );
    });
  }

  /**
   * Handle upstream response
   */
  private handleResponse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    _options: http.RequestOptions,
    onClientDisconnect: () => void,
    _abortController: AbortController,
    _abortSignal: AbortSignal,
    _attempt: number,
    _maxRetries: number,
    resolve: (value: ProxyResult) => void,
    _reject: (reason: unknown) => void
  ): void {
    const { clientId, provider, originalModel, res: clientRes, clientSurface } = task;
    const protocol = resolvedUpstreamProtocol(task);
    const upstreamWire: ApiSurface =
      protocol === "anthropic"
        ? "anthropic"
        : protocol === "responses"
          ? "openai_responses"
          : "openai";
    const needsResponseConversion = clientWireOf(clientSurface) !== protocol;

    const ttfb = Date.now() - ctx.requestSentTime;
    const duration = Date.now() - ctx.startTime;
    const status = proxyRes.statusCode || 200;
    ctx.firstByteTime = Date.now();

    log.info(
      `[Perf:${clientId}] TTFB: ${ttfb}ms (upstream response headers, total elapsed: ${duration}ms)`
    );

    // Log response
    if (status >= 400) {
      log.warn(`Response from ${provider.id}: ${status} (${duration}ms)`);
    } else {
      log.debug(`Response from ${provider.id}: ${status} (${duration}ms)`);
    }

    // Collect response headers
    const responseHeaders: Record<string, string | string[]> = {};
    for (const [key, value] of Object.entries(proxyRes.headers)) {
      if (value && !EXCLUDED_HEADERS.has(key.toLowerCase())) {
        responseHeaders[key] = value;
      }
    }
    // writeHead(status, headers) replaces CORS set in handleRequest — re-apply here.
    applyClientCorsHeaders(responseHeaders);
    ctx.responseHeadersMasked = maskHeadersForLog(responseHeaders);

    const contentType = String(proxyRes.headers["content-type"] ?? "").toLowerCase();
    const isJsonResponse = contentType.includes("application/json");
    const isSSEResponse = contentType.includes("text/event-stream");

    /** Do not route through chat completion / Responses JSON converters — use buffered handlers + GET /models list conversion. */
    const skipStructuredChatJsonConverters =
      task.method === "GET" &&
      (isModelsListUpstreamPath(task.requestPath) || isModelDetailUpstreamPath(task.requestPath));

    // A 200 SSE body is aggregated by the buffered converters unless the client asked for a
    // stream we can relay live (handled by the true-streaming branches below).
    const responsesClientWantsLiveStream = Boolean(task.responsesStreamRequested && clientRes);
    const anthropicClientWantsLiveChatStream =
      Boolean(task.streamRequested && clientRes) &&
      task.upstreamResponseFormat !== "responses" &&
      !platformRequiresBufferedChatResponse(provider.baseUrl, platformMatchOptions(provider));

    if (
      !skipStructuredChatJsonConverters &&
      needsResponseConversion &&
      clientSurface === "openai_responses" &&
      upstreamWire === "openai" &&
      status === 200 &&
      (isJsonResponse || (isSSEResponse && !responsesClientWantsLiveStream))
    ) {
      this.handleOpenAIChatJsonToResponsesForClient(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        originalModel,
        resolve
      );
      return;
    }

    // Responses→Chat true SSE streaming: upstream returned SSE with stream=true
    if (
      needsResponseConversion &&
      clientSurface === "openai_responses" &&
      upstreamWire === "openai" &&
      isSSEResponse &&
      task.responsesStreamRequested &&
      clientRes
    ) {
      if (status === 200) {
        this.handleOpenAISseToResponsesSse(
          proxyRes,
          task,
          ctx,
          onClientDisconnect,
          status,
          responseHeaders,
          originalModel,
          resolve
        );
      } else {
        this.handleCrossProtocolSseError(
          proxyRes,
          task,
          ctx,
          onClientDisconnect,
          status,
          responseHeaders,
          resolve
        );
      }
      return;
    }

    if (
      !skipStructuredChatJsonConverters &&
      clientSurface === "openai_responses" &&
      upstreamWire === "anthropic" &&
      status === 200 &&
      isJsonResponse
    ) {
      this.handleAnthropicJsonToOpenAIResponsesForClient(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        originalModel,
        resolve
      );
      return;
    }

    // Chat→Anthropic true SSE streaming: upstream kept stream=true for an Anthropic client.
    if (
      !skipStructuredChatJsonConverters &&
      needsResponseConversion &&
      upstreamWire === "openai" &&
      clientSurface === "anthropic" &&
      status === 200 &&
      isSSEResponse &&
      anthropicClientWantsLiveChatStream
    ) {
      this.handleOpenAISseToAnthropicSse(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        originalModel,
        resolve
      );
      return;
    }

    const liveResponsesStream =
      protocol === "responses" &&
      provider.providerType === "openai_responses" &&
      !task.hasHostedWebSearch &&
      Boolean(clientRes) &&
      isSSEResponse &&
      status === 200 &&
      (Boolean(task.streamRequested) || Boolean(task.responsesStreamRequested));

    if (
      !skipStructuredChatJsonConverters &&
      needsResponseConversion &&
      protocol === "responses" &&
      clientSurface === "openai" &&
      status === 200 &&
      liveResponsesStream
    ) {
      this.handleResponsesSseToChatSse(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        originalModel,
        resolve,
        "chat"
      );
      return;
    }

    if (
      !skipStructuredChatJsonConverters &&
      needsResponseConversion &&
      protocol === "responses" &&
      clientSurface === "anthropic" &&
      liveResponsesStream
    ) {
      this.handleResponsesSseToChatSse(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        originalModel,
        resolve,
        "anthropic"
      );
      return;
    }

    if (
      !skipStructuredChatJsonConverters &&
      needsResponseConversion &&
      protocol === "responses" &&
      clientSurface === "openai" &&
      status === 200 &&
      (isJsonResponse || isSSEResponse)
    ) {
      this.handleResponsesJsonToChatResponse(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        originalModel,
        resolve
      );
      return;
    }

    if (
      !skipStructuredChatJsonConverters &&
      needsResponseConversion &&
      protocol === "responses" &&
      clientSurface === "anthropic" &&
      status === 200 &&
      (isJsonResponse || isSSEResponse)
    ) {
      this.handleResponsesJsonToAnthropicResponse(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        originalModel,
        resolve
      );
      return;
    }

    if (
      !skipStructuredChatJsonConverters &&
      needsResponseConversion &&
      upstreamWire === "openai" &&
      clientSurface === "anthropic" &&
      status === 200 &&
      (isJsonResponse || isSSEResponse)
    ) {
      this.handleOpenAIJsonToAnthropicResponse(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        originalModel,
        resolve
      );
      return;
    }

    if (
      !skipStructuredChatJsonConverters &&
      needsResponseConversion &&
      upstreamWire === "anthropic" &&
      status === 200 &&
      isJsonResponse
    ) {
      this.handleAnthropicJsonToOpenAIResponse(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        originalModel,
        resolve
      );
      return;
    }

    // Anthropic upstream SSE → OpenAI Chat Completions SSE or Responses API SSE (true streaming).
    if (needsResponseConversion && upstreamWire === "anthropic" && isSSEResponse && clientRes) {
      if (status === 200) {
        if (clientSurface === "openai") {
          this.handleAnthropicSseToOpenAIChat(
            proxyRes,
            task,
            ctx,
            onClientDisconnect,
            status,
            responseHeaders,
            originalModel,
            resolve
          );
          return;
        }
        if (clientSurface === "openai_responses") {
          this.handleAnthropicSseToResponsesSseThroughChat(
            proxyRes,
            task,
            ctx,
            onClientDisconnect,
            status,
            responseHeaders,
            originalModel,
            resolve
          );
          return;
        }
      }
      this.handleCrossProtocolSseError(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        resolve
      );
      return;
    }

    if (needsResponseConversion && isSSEResponse && clientRes) {
      this.handleCrossProtocolSseError(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        resolve
      );
      return;
    }

    const shouldBufferGlmAnthropicHostedSearchSse =
      !needsResponseConversion &&
      upstreamWire === "anthropic" &&
      clientSurface === "anthropic" &&
      status === 200 &&
      isSSEResponse &&
      clientRes &&
      task.hasHostedWebSearch;

    if (shouldBufferGlmAnthropicHostedSearchSse) {
      this.handleAnthropicSseBufferedWebSearchPassthrough(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        resolve
      );
      return;
    }

    const shouldStreamAnthropicSsePlatformTransform =
      !needsResponseConversion &&
      upstreamWire === "anthropic" &&
      clientSurface === "anthropic" &&
      status === 200 &&
      isSSEResponse &&
      clientRes &&
      matchAnthropicSseRule(provider.baseUrl, platformMatchOptions(provider))?.anthropicSseStream;

    if (shouldStreamAnthropicSsePlatformTransform) {
      this.handleAnthropicSseStreamingPlatformTransform(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        resolve
      );
      return;
    }

    if (isSSEResponse && clientRes) {
      this.handleSSEResponse(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        resolve
      );
      return;
    }

    // Non-streaming: buffer the response
    this.handleBufferedResponse(
      proxyRes,
      task,
      ctx,
      onClientDisconnect,
      status,
      responseHeaders,
      resolve
    );
  }

  /** Anthropic upstream SSE → client OpenAI Chat Completions SSE. */
  private handleAnthropicSseToOpenAIChat(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes } = task;
    if (!clientRes) {
      resolve({
        statusCode: 500,
        headers: {},
        duration: Date.now() - ctx.startTime,
        errorMessage: "Missing client response for Anthropic SSE conversion",
      });
      return;
    }

    const sseHeaders = headersForResponsesSse(responseHeaders);
    log.info(`[A->Chat SSE] ${clientId}: anthropic → OpenAI chunks (${provider.id})`);
    clientRes.writeHead(status, sseHeaders);

    const chatState = createAnthropicToOpenAISseState(originalModel ?? task.originalModel ?? "");
    const upstreamLog: Buffer[] = [];

    const sseBuffer = createAnthropicSseEnvelopeBuffer(envelope => {
      const fragments = processAnthropicStreamEnvelope(chatState, envelope);
      for (const line of fragments) {
        if (!ctx.clientDisconnected) {
          this.writeClientStreamForLog(clientRes, line, ctx);
        }
      }
    });

    proxyRes.on("data", (chunk: Buffer) => {
      if (!ctx.upstreamTerminalSeen && chunkContainsTerminalMarker(chunk)) {
        ctx.upstreamTerminalSeen = true;
      }
      this.recordUpstreamChunkForLog(chunk, upstreamLog, ctx);
      sseBuffer.push(chunk);
    });

    proxyRes.on("end", () => {
      ctx.upstreamEndedNaturally = true;
      sseBuffer.flush();
      if (!ctx.clientDisconnected) {
        if (!chatState.streamingFinished) {
          for (const line of flushAnthropicToOpenAISseFinal(chatState)) {
            this.writeClientStreamForLog(clientRes, line, ctx);
          }
        }
        clientRes.end();
      }

      clientRes.off("close", onClientDisconnect);
      const aborted = ctx.clientDisconnected && !ctx.upstreamEndedNaturally;
      task.streamCompleted = !aborted;
      ctx.streamCompleted = task.streamCompleted;
      const duration = Date.now() - ctx.startTime;
      this.responseLogger.logResponse(
        clientId,
        duration,
        aborted ? 499 : status,
        ctx.responseChunks,
        aborted ? "Client disconnected" : undefined,
        this.upstreamLogBody(upstreamLog),
        ttfbForStreamLog(ctx, true),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );
      resolve({
        statusCode: aborted ? 499 : status,
        headers: sseHeaders,
        duration,
        streamed: true,
        streamCompleted: task.streamCompleted,
        errorMessage: aborted ? "Client disconnected" : undefined,
      });
    });

    proxyRes.on("error", err => {
      log.error(`[A->Chat SSE] upstream error ${provider.id}`, err);
      clientRes.off("close", onClientDisconnect);
      if (!ctx.clientDisconnected && !clientRes.writableEnded) {
        clientRes.end();
      }
    });

    clientRes.on("error", () => {
      proxyRes.destroy();
    });
  }

  /** OpenAI Chat upstream SSE → client Anthropic Messages SSE (true streaming). */
  private handleOpenAISseToAnthropicSse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes } = task;
    if (!clientRes) {
      resolve({
        statusCode: 500,
        headers: {},
        duration: Date.now() - ctx.startTime,
        errorMessage: "Missing client response for Chat SSE conversion",
      });
      return;
    }

    const sseHeaders = headersForResponsesSse(responseHeaders);
    log.info(`[Chat->A SSE] ${clientId}: OpenAI chunks → Anthropic events (${provider.id})`);
    clientRes.writeHead(status, sseHeaders);

    const state = createOpenAIChatToAnthropicSseState(originalModel ?? task.originalModel ?? "");
    const upstreamLog: Buffer[] = [];

    const writeEvents = (events: string[]): void => {
      for (const event of events) {
        if (!ctx.clientDisconnected) {
          this.writeClientStreamForLog(clientRes, event, ctx);
        }
      }
    };

    const lineBuffer = createSseLineBuffer(line => {
      if (!line.startsWith("data:")) {
        return;
      }
      writeEvents(processOpenAIChatSseChunkToAnthropic(state, line.slice(5).trim()));
    });

    proxyRes.on("data", (chunk: Buffer) => {
      if (!ctx.upstreamTerminalSeen && chunkContainsTerminalMarker(chunk)) {
        ctx.upstreamTerminalSeen = true;
      }
      this.recordUpstreamChunkForLog(chunk, upstreamLog, ctx);
      lineBuffer.feed(chunk);
    });

    proxyRes.on("end", () => {
      ctx.upstreamEndedNaturally = true;
      lineBuffer.flush();
      writeEvents(flushOpenAIChatToAnthropicSse(state));
      if (!ctx.clientDisconnected) {
        clientRes.end();
      }

      clientRes.off("close", onClientDisconnect);
      const aborted = ctx.clientDisconnected && !ctx.upstreamEndedNaturally;
      task.streamCompleted = !aborted;
      ctx.streamCompleted = task.streamCompleted;
      const duration = Date.now() - ctx.startTime;
      const errorMessage = aborted ? "Client disconnected" : state.errorMessage;
      this.responseLogger.logResponse(
        clientId,
        duration,
        aborted ? 499 : status,
        ctx.responseChunks,
        errorMessage,
        this.upstreamLogBody(upstreamLog),
        ttfbForStreamLog(ctx, true),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );
      resolve({
        statusCode: aborted ? 499 : status,
        headers: sseHeaders,
        duration,
        streamed: true,
        streamCompleted: task.streamCompleted,
        errorMessage,
      });
    });

    proxyRes.on("error", err => {
      log.error(`[Chat->A SSE] upstream error ${provider.id}`, err);
      clientRes.off("close", onClientDisconnect);
      if (ctx.upstreamTimedOut || ctx.clientDisconnected || clientRes.writableEnded) {
        return;
      }
      if (!state.finished) {
        this.writeClientStreamForLog(
          clientRes,
          formatAnthropicSseError(502, `Upstream stream error: ${err.message}`, "api_error"),
          ctx
        );
      }
      clientRes.end();
    });

    clientRes.on("error", () => {
      proxyRes.destroy();
    });
  }

  /** Anthropic upstream SSE → Responses SSE via Chat completion chunk bridge. */
  private handleAnthropicSseToResponsesSseThroughChat(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { provider, res: clientRes } = task;
    if (!clientRes) {
      resolve({
        statusCode: 500,
        headers: {},
        duration: Date.now() - ctx.startTime,
        errorMessage: "Missing client response for Anthropic→Responses SSE",
      });
      return;
    }

    const sseHeaders = headersForResponsesSse(responseHeaders);
    log.info(`[A->Responses SSE] anthropic sse → Responses (${provider.id})`);
    clientRes.writeHead(status, sseHeaders);

    const chatState = createAnthropicToOpenAISseState(originalModel ?? task.originalModel ?? "");
    const respState = createStreamingState({ echo: task.originalResponsesEcho });
    const upstreamLog: Buffer[] = [];

    const feedSyntheticChatCompletionChunk = (line: string): void => {
      const trimmed = line.trimEnd();
      const payload = trimmed.startsWith("data:") ? trimmed.slice(5).trim() : trimmed;
      if (!payload) {
        return;
      }
      const synth = processStreamingChunk(respState, payload);
      for (const ev of synth) {
        if (!ctx.clientDisconnected) {
          this.writeClientStreamForLog(clientRes, ev, ctx);
        }
      }
    };

    const sseBuffer = createAnthropicSseEnvelopeBuffer(envelope => {
      const fragments = processAnthropicStreamEnvelope(chatState, envelope);
      for (const line of fragments) {
        feedSyntheticChatCompletionChunk(line);
      }
    });

    proxyRes.on("data", (chunk: Buffer) => {
      if (!ctx.upstreamTerminalSeen && chunkContainsTerminalMarker(chunk)) {
        ctx.upstreamTerminalSeen = true;
      }
      this.recordUpstreamChunkForLog(chunk, upstreamLog, ctx);
      sseBuffer.push(chunk);
    });

    proxyRes.on("end", () => {
      ctx.upstreamEndedNaturally = true;
      sseBuffer.flush();
      if (!ctx.clientDisconnected && !chatState.streamingFinished) {
        for (const line of flushAnthropicToOpenAISseFinal(chatState)) {
          feedSyntheticChatCompletionChunk(line);
        }
      }
      if (!ctx.clientDisconnected && respState.phase !== "done") {
        for (const ev of processStreamingChunk(respState, "[DONE]")) {
          this.writeClientStreamForLog(clientRes, ev, ctx);
        }
      }

      clientRes.off("close", onClientDisconnect);
      if (!ctx.clientDisconnected) {
        clientRes.end();
      }

      const aborted = ctx.clientDisconnected && !ctx.upstreamEndedNaturally;
      task.streamCompleted = !aborted;
      ctx.streamCompleted = task.streamCompleted;

      const duration = Date.now() - ctx.startTime;
      const { clientId } = task;
      this.responseLogger.logResponse(
        clientId,
        duration,
        aborted ? 499 : status,
        ctx.responseChunks,
        aborted ? "Client disconnected" : undefined,
        this.upstreamLogBody(upstreamLog),
        ttfbForStreamLog(ctx, true),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );

      resolve({
        statusCode: aborted ? 499 : status,
        headers: sseHeaders,
        duration,
        streamed: true,
        streamCompleted: task.streamCompleted,
        errorMessage: aborted ? "Client disconnected" : undefined,
      });
    });

    proxyRes.on("error", err => {
      log.error(`[A->Responses SSE via stream] upstream error ${provider.id}`, err);
      clientRes.off("close", onClientDisconnect);
      if (!ctx.clientDisconnected && !clientRes.writableEnded) {
        clientRes.end();
      }
    });

    clientRes.on("error", () => {
      proxyRes.destroy();
    });
  }

  /**
   * Cross-protocol SSE error: buffer upstream body, extract error, emit client-native SSE error events.
   */
  private handleCrossProtocolSseError(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes, clientSurface, originalModel } = task;

    if (!clientRes) {
      this.handleBufferedResponse(
        proxyRes,
        task,
        ctx,
        onClientDisconnect,
        status,
        responseHeaders,
        resolve
      );
      return;
    }

    let upstreamBody = "";
    proxyRes.on("data", (chunk: Buffer) => {
      if (!ctx.upstreamTerminalSeen && chunkContainsTerminalMarker(chunk)) {
        ctx.upstreamTerminalSeen = true;
      }
      upstreamBody += chunk.toString();
      if (ctx.captureResponse) {
        ctx.responseChunks.push(chunk);
      }
    });

    proxyRes.on("end", () => {
      ctx.upstreamEndedNaturally = true;
      clientRes.off("close", onClientDisconnect);

      const err = extractUpstreamSseError(upstreamBody, status);
      let sseBody: string;
      let outHeaders: Record<string, string | string[]>;

      if (clientSurface === "anthropic") {
        sseBody = formatAnthropicSseError(status, err.message, err.type);
        outHeaders = {
          ...responseHeaders,
          "content-type": "text/event-stream; charset=utf-8",
        };
      } else if (clientSurface === "openai_responses") {
        sseBody = formatOpenAIResponsesSseError(
          status,
          err.message,
          err.code,
          originalModel ?? task.originalModel
        );
        outHeaders = headersForResponsesSse(responseHeaders);
      } else {
        sseBody = formatOpenAIChatSseError(status, err.message, err.code);
        outHeaders = {
          ...responseHeaders,
          "content-type": "text/event-stream; charset=utf-8",
        };
      }

      log.info(
        `[SSE Error] ${clientId}: surface=${clientSurface} status=${status} upstream=${provider.id} message=${err.message}`
      );

      ctx.originalResponseBody = upstreamBody;
      if (ctx.captureResponse) {
        ctx.responseChunks = [Buffer.from(sseBody, "utf-8")];
      }

      if (!ctx.clientDisconnected) {
        clientRes.writeHead(status, outHeaders);
        clientRes.write(sseBody);
        clientRes.end();
      }

      const aborted = ctx.clientDisconnected && !ctx.upstreamEndedNaturally;
      task.streamCompleted = !aborted;
      ctx.streamCompleted = task.streamCompleted;

      const duration = Date.now() - ctx.startTime;
      this.responseLogger.logResponse(
        clientId,
        duration,
        aborted ? 499 : status,
        ctx.responseChunks,
        err.message,
        upstreamBody,
        ttfbForStreamLog(ctx, false),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );

      resolve({
        statusCode: aborted ? 499 : status,
        headers: outHeaders,
        body: sseBody,
        duration,
        streamed: true,
        streamCompleted: task.streamCompleted,
        responseBodyChunks: ctx.responseChunks,
        originalResponseBody: upstreamBody,
        errorMessage: err.message,
      });
    });

    proxyRes.on("error", err => {
      log.error(`[SSE Error] upstream error ${provider.id}`, err);
      clientRes.off("close", onClientDisconnect);
      if (!ctx.clientDisconnected && !clientRes.writableEnded) {
        clientRes.end();
      }
    });

    clientRes.on("error", () => {
      proxyRes.destroy();
    });
  }

  /**
   * Upstream OpenAI JSON -> client Anthropic message JSON
   */
  private handleOpenAIJsonToAnthropicResponse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes } = task;

    const bodyChunks: Buffer[] = [];
    proxyRes.on("data", (chunk: Buffer) => {
      bodyChunks.push(chunk);
    });

    proxyRes.on("end", () => {
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }
      const responseBody = Buffer.concat(bodyChunks).toString("utf-8");
      ctx.originalResponseBody = responseBody;
      const duration = Date.now() - ctx.startTime;

      try {
        const { anthropic: anthropicResponse } = convertBufferedChatToAnthropic(
          responseBody,
          provider,
          originalModel
        );

        if (task.streamRequested) {
          const sse = formatAnthropicMessageSse(anthropicResponse);
          log.info(`[O->A] synthetic SSE: bytes=${sse.length}`);
          ctx.responseChunks.push(Buffer.from(sse, "utf-8"));
          this.responseLogger.logResponse(
            clientId,
            duration,
            status,
            ctx.responseChunks,
            undefined,
            ctx.originalResponseBody,
            ttfbForStreamLog(ctx, false),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: status,
            headers: {
              ...responseHeaders,
              "content-type": "text/event-stream; charset=utf-8",
            },
            body: sse,
            duration,
            responseBodyChunks: ctx.responseChunks,
            originalResponseBody: ctx.originalResponseBody,
          });
          return;
        }

        ctx.responseChunks.push(Buffer.from(JSON.stringify(anthropicResponse), "utf-8"));

        this.responseLogger.logResponse(
          clientId,
          duration,
          status,
          ctx.responseChunks,
          undefined,
          ctx.originalResponseBody,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );

        resolve({
          statusCode: status,
          headers: headersForJsonBody(responseHeaders),
          body: JSON.stringify(anthropicResponse),
          duration,
          responseBodyChunks: ctx.responseChunks,
          originalResponseBody: ctx.originalResponseBody,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        log.warn(`[O->A response] Conversion failed for ${provider.id}: ${errMsg}`);

        const errorResponse = {
          type: "error",
          error: {
            type: "api_error",
            message: `Response format conversion failed: ${errMsg}`,
          },
        };
        const errorBody = JSON.stringify(errorResponse);

        ctx.responseChunks.push(Buffer.from(errorBody, "utf-8"));

        this.responseLogger.logResponse(
          clientId,
          duration,
          502,
          ctx.responseChunks,
          `OpenAI conversion failed: ${errMsg}`,
          ctx.originalResponseBody,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );

        resolve({
          statusCode: 502,
          headers: { "Content-Type": "application/json" },
          body: errorBody,
          duration,
          responseBodyChunks: ctx.responseChunks,
          errorMessage: `OpenAI conversion failed: ${errMsg}`,
        });
      }
    });
  }

  /**
   * Upstream Responses JSON -> client Chat Completions JSON (or synthetic Chat SSE).
   */
  private handleResponsesJsonToChatResponse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, res: clientRes } = task;
    const bodyChunks: Buffer[] = [];
    proxyRes.on("data", (chunk: Buffer) => {
      bodyChunks.push(chunk);
    });
    proxyRes.on("end", () => {
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }
      const responseBody = Buffer.concat(bodyChunks).toString("utf-8");
      ctx.originalResponseBody = responseBody;
      const duration = Date.now() - ctx.startTime;
      try {
        const chat = convertBufferedResponsesToChat(responseBody, originalModel);
        if (task.streamRequested) {
          const sse = formatOpenAIChatCompletionsSse(chat);
          ctx.responseChunks.push(Buffer.from(sse, "utf-8"));
          this.responseLogger.logResponse(
            clientId,
            duration,
            status,
            ctx.responseChunks,
            undefined,
            ctx.originalResponseBody,
            ttfbForStreamLog(ctx, false),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: status,
            headers: headersForResponsesSse(responseHeaders),
            body: sse,
            duration,
            responseBodyChunks: ctx.responseChunks,
            originalResponseBody: ctx.originalResponseBody,
          });
          return;
        }
        const json = JSON.stringify(chat);
        ctx.responseChunks.push(Buffer.from(json, "utf-8"));
        this.responseLogger.logResponse(
          clientId,
          duration,
          status,
          ctx.responseChunks,
          undefined,
          ctx.originalResponseBody,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );
        resolve({
          statusCode: status,
          headers: { ...responseHeaders, "content-type": "application/json" },
          body: json,
          duration,
          responseBodyChunks: ctx.responseChunks,
          originalResponseBody: ctx.originalResponseBody,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        resolve({
          statusCode: 502,
          headers: {},
          duration,
          errorMessage: `Responses conversion failed: ${errMsg}`,
        });
      }
    });
  }

  /**
   * Live Responses SSE → Chat SSE, optionally onward to Anthropic SSE.
   */
  private handleResponsesSseToChatSse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void,
    client: "chat" | "anthropic"
  ): void {
    const { clientId, provider, res: clientRes } = task;
    if (!clientRes) {
      resolve({
        statusCode: 500,
        headers: {},
        duration: Date.now() - ctx.startTime,
        errorMessage: "Missing client response for Responses SSE conversion",
      });
      return;
    }
    const sseHeaders = headersForResponsesSse(responseHeaders);
    clientRes.writeHead(status, sseHeaders);
    const chatState = createResponsesToChatSseState(originalModel ?? task.originalModel ?? "");
    const anthropicState =
      client === "anthropic"
        ? createOpenAIChatToAnthropicSseState(originalModel ?? task.originalModel ?? "")
        : undefined;
    const upstreamLog: Buffer[] = [];

    const writeClient = (text: string): void => {
      if (!ctx.clientDisconnected) {
        this.writeClientStreamForLog(clientRes, text, ctx);
      }
    };

    const emitChatEvents = (events: string[]): void => {
      for (const event of events) {
        if (!anthropicState) {
          writeClient(event);
          continue;
        }
        for (const line of event.split("\n")) {
          if (!line.startsWith("data:")) {
            continue;
          }
          const payload = line.slice(5).trim();
          for (const anthropicEvent of processOpenAIChatSseChunkToAnthropic(
            anthropicState,
            payload
          )) {
            writeClient(anthropicEvent);
          }
        }
      }
    };

    const lineBuffer = createSseLineBuffer(line => {
      if (!line.startsWith("data:")) {
        return;
      }
      const raw = line.slice(5).trim();
      if (!raw || raw === "[DONE]") {
        return;
      }
      try {
        const payload = JSON.parse(raw) as Record<string, unknown>;
        emitChatEvents(processResponsesSsePayloadToChat(chatState, payload));
      } catch {
        /* ignore malformed upstream lines */
      }
    });

    proxyRes.on("data", (chunk: Buffer) => {
      if (!ctx.upstreamTerminalSeen && chunkContainsTerminalMarker(chunk)) {
        ctx.upstreamTerminalSeen = true;
      }
      this.recordUpstreamChunkForLog(chunk, upstreamLog, ctx);
      lineBuffer.feed(chunk);
    });

    proxyRes.on("end", () => {
      ctx.upstreamEndedNaturally = true;
      lineBuffer.flush();
      emitChatEvents(flushResponsesSseToChat(chatState));
      if (anthropicState) {
        for (const event of flushOpenAIChatToAnthropicSse(anthropicState)) {
          writeClient(event);
        }
      }
      if (!ctx.clientDisconnected) {
        clientRes.end();
      }
      clientRes.off("close", onClientDisconnect);
      const aborted = ctx.clientDisconnected && !ctx.upstreamEndedNaturally;
      task.streamCompleted = !aborted;
      ctx.streamCompleted = task.streamCompleted;
      const duration = Date.now() - ctx.startTime;
      const errorMessage = aborted ? "Client disconnected" : chatState.errorMessage;
      this.responseLogger.logResponse(
        clientId,
        duration,
        aborted ? 499 : status,
        ctx.responseChunks,
        errorMessage,
        this.upstreamLogBody(upstreamLog),
        ttfbForStreamLog(ctx, true),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );
      resolve({
        statusCode: aborted ? 499 : status,
        headers: sseHeaders,
        duration,
        responseBodyChunks: ctx.responseChunks,
        originalResponseBody: this.upstreamLogBody(upstreamLog),
        ...(errorMessage ? { errorMessage } : {}),
      });
    });

    proxyRes.on("error", err => {
      log.error(`[Responses SSE] upstream error for ${provider.id}`, err);
      clientRes.end();
    });
    clientRes.on("error", (err: Error) => {
      log.error(`[Responses SSE] client error for ${provider.id}: ${err.message}`);
      proxyRes.destroy();
    });
  }

  /**
   * Upstream OpenAI Responses API JSON -> client Anthropic Messages JSON (platform transforms enrich content).
   */
  private handleResponsesJsonToAnthropicResponse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes } = task;

    const bodyChunks: Buffer[] = [];
    proxyRes.on("data", (chunk: Buffer) => {
      bodyChunks.push(chunk);
    });

    proxyRes.on("end", () => {
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }
      const responseBody = Buffer.concat(bodyChunks).toString("utf-8");
      ctx.originalResponseBody = responseBody;
      const duration = Date.now() - ctx.startTime;

      try {
        const anthropicResponse = convertBufferedResponsesToAnthropic(
          responseBody,
          provider,
          originalModel
        );

        if (task.streamRequested) {
          const sse = formatAnthropicMessageSse(anthropicResponse);
          log.info(`[Responses->A] synthetic SSE: bytes=${sse.length}`);
          ctx.responseChunks.push(Buffer.from(sse, "utf-8"));
          this.responseLogger.logResponse(
            clientId,
            duration,
            status,
            ctx.responseChunks,
            undefined,
            ctx.originalResponseBody,
            ttfbForStreamLog(ctx, false),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: status,
            headers: {
              ...responseHeaders,
              "content-type": "text/event-stream; charset=utf-8",
            },
            body: sse,
            duration,
            responseBodyChunks: ctx.responseChunks,
            originalResponseBody: ctx.originalResponseBody,
          });
          return;
        }

        ctx.responseChunks.push(Buffer.from(JSON.stringify(anthropicResponse), "utf-8"));

        this.responseLogger.logResponse(
          clientId,
          duration,
          status,
          ctx.responseChunks,
          undefined,
          ctx.originalResponseBody,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );

        resolve({
          statusCode: status,
          headers: headersForJsonBody(responseHeaders),
          body: JSON.stringify(anthropicResponse),
          duration,
          responseBodyChunks: ctx.responseChunks,
          originalResponseBody: ctx.originalResponseBody,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        log.warn(`[Responses->A response] Conversion failed for ${provider.id}: ${errMsg}`);

        const errorResponse = {
          type: "error",
          error: {
            type: "api_error",
            message: `Response format conversion failed: ${errMsg}`,
          },
        };
        const errorBody = JSON.stringify(errorResponse);

        ctx.responseChunks.push(Buffer.from(errorBody, "utf-8"));

        this.responseLogger.logResponse(
          clientId,
          duration,
          502,
          ctx.responseChunks,
          `Responses conversion failed: ${errMsg}`,
          ctx.originalResponseBody,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );

        resolve({
          statusCode: 502,
          headers: { "Content-Type": "application/json" },
          body: errorBody,
          duration,
          responseBodyChunks: ctx.responseChunks,
          errorMessage: `Responses conversion failed: ${errMsg}`,
        });
      }
    });
  }

  /**
   * Upstream Anthropic message JSON -> client OpenAI chat.completion JSON
   */
  private handleAnthropicJsonToOpenAIResponse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes } = task;
    let responseBody = "";
    proxyRes.on("data", (chunk: Buffer) => {
      responseBody += chunk.toString();
    });
    proxyRes.on("end", () => {
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }
      ctx.originalResponseBody = responseBody;
      const duration = Date.now() - ctx.startTime;
      try {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- JSON.parse
        const parsed = JSON.parse(responseBody);
        if (!isAnthropicMessageResponse(parsed)) {
          throw new Error("Response is not a valid Anthropic non-streaming message");
        }
        const openaiResponse = convertAnthropicResponseToOpenAI(
          parsed,
          originalModel || (parsed as { model?: string }).model || "none"
        );

        if (task.streamRequested) {
          const sse = formatOpenAIChatCompletionsSse(openaiResponse);
          log.info(`[A->ChatCompletions] synthetic SSE: bytes=${sse.length}`);
          ctx.responseChunks.push(Buffer.from(sse, "utf-8"));
          this.responseLogger.logResponse(
            clientId,
            duration,
            status,
            ctx.responseChunks,
            undefined,
            ctx.originalResponseBody,
            ttfbForStreamLog(ctx, false),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: status,
            headers: headersForResponsesSse(responseHeaders),
            body: sse,
            duration,
            responseBodyChunks: ctx.responseChunks,
            originalResponseBody: ctx.originalResponseBody,
          });
        } else {
          const outJson = JSON.stringify(openaiResponse);
          ctx.responseChunks.push(Buffer.from(outJson, "utf-8"));
          this.responseLogger.logResponse(
            clientId,
            duration,
            status,
            ctx.responseChunks,
            undefined,
            ctx.originalResponseBody,
            ttfbForStreamLog(ctx, false),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: status,
            headers: responseHeaders,
            body: outJson,
            duration,
            responseBodyChunks: ctx.responseChunks,
            originalResponseBody: ctx.originalResponseBody,
          });
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        log.warn(`[A->O response] Conversion failed for ${provider.id}: ${errMsg}`);
        const errorResponse = {
          error: {
            type: "api_error",
            message: `Response format conversion failed: ${errMsg}`,
          },
        };
        const errorBody = JSON.stringify(errorResponse);
        ctx.responseChunks.push(Buffer.from(errorBody, "utf-8"));
        this.responseLogger.logResponse(
          clientId,
          duration,
          502,
          ctx.responseChunks,
          `Anthropic to OpenAI conversion failed: ${errMsg}`,
          ctx.originalResponseBody,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );
        resolve({
          statusCode: 502,
          headers: { "Content-Type": "application/json" },
          body: errorBody,
          duration,
          responseBodyChunks: ctx.responseChunks,
          errorMessage: `Anthropic to OpenAI conversion failed: ${errMsg}`,
        });
      }
    });
  }

  /**
   * Upstream Chat Completions JSON -> client OpenAI Responses API JSON
   */
  private handleOpenAIChatJsonToResponsesForClient(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes, responsesStreamRequested } = task;
    const bodyChunks: Buffer[] = [];
    proxyRes.on("data", (chunk: Buffer) => {
      bodyChunks.push(chunk);
    });
    proxyRes.on("end", () => {
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }
      const responseBody = Buffer.concat(bodyChunks).toString("utf-8");
      ctx.originalResponseBody = responseBody;
      const duration = Date.now() - ctx.startTime;
      try {
        const out = convertBufferedChatToResponses(
          responseBody,
          provider,
          originalModel,
          task.originalResponsesEcho
        );
        if (responsesStreamRequested) {
          const sse = formatOpenAIResponsesSse(out);
          log.debug(
            `[Chat->Responses] synthetic SSE: bytes=${sse.length}, ~${sse.split("\n\n").filter(Boolean).length} events`
          );
          ctx.responseChunks.push(Buffer.from(sse, "utf-8"));
          this.responseLogger.logResponse(
            clientId,
            duration,
            status,
            ctx.responseChunks,
            undefined,
            ctx.originalResponseBody,
            ttfbForStreamLog(ctx, false),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: status,
            headers: headersForResponsesSse(responseHeaders),
            body: sse,
            duration,
            responseBodyChunks: ctx.responseChunks,
            originalResponseBody: ctx.originalResponseBody,
          });
        } else {
          const outJson = JSON.stringify(out);
          ctx.responseChunks.push(Buffer.from(outJson, "utf-8"));
          this.responseLogger.logResponse(
            clientId,
            duration,
            status,
            ctx.responseChunks,
            undefined,
            ctx.originalResponseBody,
            ttfbForStreamLog(ctx, false),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: status,
            headers: headersForJsonBody(responseHeaders),
            body: outJson,
            duration,
            responseBodyChunks: ctx.responseChunks,
            originalResponseBody: ctx.originalResponseBody,
          });
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        log.warn(`[Chat->Responses] Conversion failed for ${provider.id}: ${errMsg}`);
        const errorBody = JSON.stringify({
          error: { type: "api_error", message: `Response format conversion failed: ${errMsg}` },
        });
        ctx.responseChunks.push(Buffer.from(errorBody, "utf-8"));
        this.responseLogger.logResponse(
          clientId,
          duration,
          502,
          ctx.responseChunks,
          `Chat to Responses failed: ${errMsg}`,
          ctx.originalResponseBody,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );
        resolve({
          statusCode: 502,
          headers: { "Content-Type": "application/json" },
          body: errorBody,
          duration,
          responseBodyChunks: ctx.responseChunks,
          errorMessage: `Chat to Responses failed: ${errMsg}`,
        });
      }
    });
  }

  /**
   * Upstream OpenAI Chat SSE -> client Responses API SSE (true streaming)
   */
  private handleOpenAISseToResponsesSse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    _originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { provider, res: clientRes, clientId } = task;

    const sseHeaders = headersForResponsesSse(responseHeaders);
    log.debug(
      `[Chat->Responses SSE] Writing headers: status=${status} keys=${Object.keys(sseHeaders).join(",")}`
    );
    clientRes!.writeHead(status, sseHeaders);

    const startTime = Date.now();
    let chunkCount = 0;
    let firstChunkTime = 0;
    let totalBytes = 0;

    const state = createStreamingState({
      echo: task.originalResponsesEcho,
      bufferContentForToolParse: platformBuffersChatContentForToolParse(
        provider.baseUrl,
        platformMatchOptions(provider)
      ),
    });
    const upstreamLog: Buffer[] = [];

    const processLine = (line: string): void => {
      // Strip "data:" prefix — upstream SSE lines come as "data: {...}" or "data: [DONE]"
      const payload = line.startsWith("data:") ? line.slice(5).trim() : line;
      const events = processStreamingChunk(state, payload);
      for (const event of events) {
        if (!ctx.clientDisconnected) {
          this.writeClientStreamForLog(clientRes!, event, ctx);
        }
      }
    };

    const lineBuffer = createSseLineBuffer(processLine);

    proxyRes.on("data", (chunk: Buffer) => {
      chunkCount++;
      totalBytes += chunk.length;
      if (!ctx.upstreamTerminalSeen && chunkContainsTerminalMarker(chunk)) {
        ctx.upstreamTerminalSeen = true;
      }
      this.recordUpstreamChunkForLog(chunk, upstreamLog, ctx);
      if (chunkCount === 1) {
        firstChunkTime = Date.now() - startTime;
        log.debug(`[Chat->Responses SSE] First chunk: ${chunk.length} bytes`);
      }
      lineBuffer.feed(chunk);
    });

    proxyRes.on("end", () => {
      ctx.upstreamEndedNaturally = true;
      clientRes!.off("close", onClientDisconnect);

      // Flush any remaining partial line
      lineBuffer.flush();

      // If stream ended without [DONE], emit completion
      if (state.phase !== "done") {
        const remaining = processStreamingChunk(state, "[DONE]");
        for (const event of remaining) {
          if (!ctx.clientDisconnected) {
            this.writeClientStreamForLog(clientRes!, event, ctx);
          }
        }
      }

      if (!ctx.clientDisconnected) {
        clientRes!.end();
      }

      const aborted = ctx.clientDisconnected && !ctx.upstreamEndedNaturally;
      task.streamCompleted = !aborted;
      ctx.streamCompleted = task.streamCompleted;

      const streamMs = Date.now() - startTime;
      const duration = Date.now() - ctx.startTime;
      log.info(
        `[Chat->Responses SSE] ${provider.id}: ${chunkCount} upstream chunks, ` +
          `${totalBytes} bytes, ${state.seq} events emitted, ` +
          `first_chunk=${firstChunkTime}ms, stream=${streamMs}ms, total=${duration}ms`
      );

      this.responseLogger.logResponse(
        clientId,
        duration,
        aborted ? 499 : status,
        ctx.responseChunks,
        aborted ? "Client disconnected" : undefined,
        this.upstreamLogBody(upstreamLog),
        ttfbForStreamLog(ctx, true),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );

      resolve({
        statusCode: aborted ? 499 : status,
        headers: sseHeaders,
        duration,
        streamed: true,
        streamCompleted: task.streamCompleted,
        responseBodyChunks: ctx.responseChunks,
        errorMessage: aborted ? "Client disconnected" : undefined,
      });
    });

    proxyRes.on("error", err => {
      log.error(`[Chat->Responses SSE] upstream error for ${provider.id}`, err);
      clientRes!.end();
    });

    clientRes!.on("error", (err: Error) => {
      log.error(`[Chat->Responses SSE] client error for ${provider.id}: ${err.message}`);
      proxyRes.destroy();
    });
  }

  /**
   * Upstream Anthropic JSON -> Chat (intermediate) -> client Responses API JSON
   */
  private handleAnthropicJsonToOpenAIResponsesForClient(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    originalModel: string | undefined,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes, responsesStreamRequested } = task;
    let responseBody = "";
    proxyRes.on("data", (chunk: Buffer) => {
      responseBody += chunk.toString();
    });
    proxyRes.on("end", () => {
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }
      ctx.originalResponseBody = responseBody;
      const duration = Date.now() - ctx.startTime;
      try {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- JSON.parse
        const parsed = JSON.parse(responseBody);
        if (!isAnthropicMessageResponse(parsed)) {
          throw new Error("Response is not a valid Anthropic non-streaming message");
        }
        const chat = convertAnthropicResponseToOpenAI(
          parsed,
          originalModel || (parsed as { model?: string }).model || "none"
        );
        const out = convertChatCompletionToResponses(
          chat,
          originalModel || chat.model,
          task.originalResponsesEcho
        );
        if (responsesStreamRequested) {
          const sse = formatOpenAIResponsesSse(out);
          log.debug(
            `[A->Responses] synthetic SSE: bytes=${sse.length}, ~${sse.split("\n\n").filter(Boolean).length} events`
          );
          ctx.responseChunks.push(Buffer.from(sse, "utf-8"));
          this.responseLogger.logResponse(
            clientId,
            duration,
            status,
            ctx.responseChunks,
            undefined,
            ctx.originalResponseBody,
            ttfbForStreamLog(ctx, false),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: status,
            headers: headersForResponsesSse(responseHeaders),
            body: sse,
            duration,
            responseBodyChunks: ctx.responseChunks,
            originalResponseBody: ctx.originalResponseBody,
          });
        } else {
          const outJson = JSON.stringify(out);
          ctx.responseChunks.push(Buffer.from(outJson, "utf-8"));
          this.responseLogger.logResponse(
            clientId,
            duration,
            status,
            ctx.responseChunks,
            undefined,
            ctx.originalResponseBody,
            ttfbForStreamLog(ctx, false),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: status,
            headers: responseHeaders,
            body: outJson,
            duration,
            responseBodyChunks: ctx.responseChunks,
            originalResponseBody: ctx.originalResponseBody,
          });
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        log.warn(`[A->Responses] Conversion failed for ${provider.id}: ${errMsg}`);
        const errorBody = JSON.stringify({
          error: { type: "api_error", message: `Response format conversion failed: ${errMsg}` },
        });
        ctx.responseChunks.push(Buffer.from(errorBody, "utf-8"));
        this.responseLogger.logResponse(
          clientId,
          duration,
          502,
          ctx.responseChunks,
          `A to Responses failed: ${errMsg}`,
          ctx.originalResponseBody,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );
        resolve({
          statusCode: 502,
          headers: { "Content-Type": "application/json" },
          body: errorBody,
          duration,
          responseBodyChunks: ctx.responseChunks,
          errorMessage: `A to Responses failed: ${errMsg}`,
        });
      }
    });
  }

  /**
   * Anthropic same-protocol SSE (GLM hosted search): buffer full upstream body, normalize
   * GLM search tool_result payloads, then emit one synthesized SSE blob to the client.
   */
  private handleAnthropicSseBufferedWebSearchPassthrough(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes } = task;
    if (!clientRes) {
      resolve({
        statusCode: 500,
        headers: {},
        duration: Date.now() - ctx.startTime,
        errorMessage: "Missing client response for buffered Anthropic SSE",
      });
      return;
    }

    log.info(`[A->A SSE buffer] Hosted web search SSE normalize (${provider.id})`);

    const chunks: Buffer[] = [];

    proxyRes.on("data", (chunk: Buffer) => {
      if (!ctx.upstreamTerminalSeen && chunkContainsTerminalMarker(chunk)) {
        ctx.upstreamTerminalSeen = true;
      }
      chunks.push(chunk);
      if (ctx.captureResponse) {
        ctx.responseChunks.push(chunk);
      }
    });

    proxyRes.on("error", (err: Error) => {
      log.error(`[${clientId}] Buffered SSE upstream error: ${err.message}`);
      if (!clientRes.writableEnded) {
        try {
          clientRes.end();
        } catch {
          // Ignore errors when ending an already-closed stream
        }
      }
    });

    clientRes.on("error", (err: Error) => {
      log.error(`[${clientId}] Client connection error during buffered SSE: ${err.message}`);
      proxyRes.destroy();
    });

    proxyRes.on("end", () => {
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }

      const totalDuration = Date.now() - ctx.startTime;

      if (ctx.clientDisconnected) {
        log.info(
          `[Perf:${clientId}] Buffered SSE end after client disconnect: ${chunks.length} chunks buffered`
        );
        this.responseLogger.logResponse(
          clientId,
          totalDuration,
          499,
          ctx.responseChunks,
          "Client disconnected",
          undefined,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );
        resolve({
          statusCode: 499,
          headers: responseHeaders,
          duration: totalDuration,
          responseBodyChunks: ctx.responseChunks,
          streamed: true,
          streamCompleted: false,
          errorMessage: "Client disconnected",
        });
        return;
      }

      const rawConcat = Buffer.concat(chunks).toString("utf-8");

      try {
        let rows = parseAnthropicSseRows(rawConcat);
        rows = applyAnthropicSseRowsPlatformTransform(
          rows,
          provider.baseUrl,
          platformMatchOptions(provider)
        );
        const outgoing = serializeAnthropicSseRows(rows);

        if (ctx.captureResponse) {
          ctx.responseChunks.length = 0;
          if (outgoing.length > 0) {
            ctx.responseChunks.push(Buffer.from(outgoing, "utf-8"));
          }
        }

        clientRes.writeHead(status, responseHeaders);
        clientRes.end(Buffer.from(outgoing, "utf-8"));
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        log.warn(
          `[${clientId}] Buffered Anthropic SSE transform failed (${provider.id}): ${errMsg}; replaying raw upstream stream`
        );
        if (ctx.captureResponse) {
          ctx.responseChunks.length = 0;
          for (const c of chunks) {
            ctx.responseChunks.push(c);
          }
        }
        clientRes.writeHead(status, responseHeaders);
        clientRes.end(Buffer.concat(chunks));
      }

      task.streamCompleted = true;
      this.responseLogger.logResponse(
        clientId,
        totalDuration,
        status,
        ctx.responseChunks,
        undefined,
        undefined,
        ttfbForStreamLog(ctx, false),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );
      resolve({
        statusCode: status,
        headers: responseHeaders,
        duration: totalDuration,
        responseBodyChunks: ctx.responseChunks,
        streamed: true,
        streamCompleted: true,
      });
    });
  }

  /**
   * Anthropic same-protocol SSE with per-event platform transforms (e.g. LongCat `message_start` usage).
   */
  private handleAnthropicSseStreamingPlatformTransform(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, provider, res: clientRes } = task;
    if (!clientRes) {
      resolve({
        statusCode: 500,
        headers: {},
        duration: Date.now() - ctx.startTime,
        errorMessage: "Missing client response for Anthropic SSE platform transform",
      });
      return;
    }

    log.info(`[A->A SSE stream] Platform Anthropic SSE transform (${provider.id})`);
    clientRes.writeHead(status, responseHeaders);

    const upstreamLog: Buffer[] = [];
    const sseBuffer = createAnthropicSseEnvelopeBuffer(envelope => {
      if (ctx.clientDisconnected) {
        return;
      }
      const rows = applyAnthropicSseRowsPlatformTransform(
        [{ data: envelope }],
        provider.baseUrl,
        platformMatchOptions(provider)
      );
      const outgoing = serializeAnthropicSseRows(rows);
      if (outgoing.length > 0) {
        this.writeClientStreamForLog(clientRes, outgoing, ctx);
      }
    });

    proxyRes.on("data", (chunk: Buffer) => {
      ctx.streamChunkCount++;
      ctx.streamTotalBytes += chunk.length;

      if (!ctx.upstreamTerminalSeen && chunkContainsTerminalMarker(chunk)) {
        ctx.upstreamTerminalSeen = true;
      }

      if (!ctx.firstChunkLogged) {
        ctx.firstChunkLogged = true;
        const firstChunkDelay = Date.now() - ctx.firstByteTime;
        log.info(
          `[Perf:${clientId}] FirstChunk: ${firstChunkDelay}ms after headers, ${chunk.length} bytes`
        );
      }

      this.recordUpstreamChunkForLog(chunk, upstreamLog, ctx);
      sseBuffer.push(chunk);
    });

    proxyRes.on("error", (err: Error) => {
      log.error(`[${clientId}] Anthropic SSE platform transform upstream error: ${err.message}`);
      if (!clientRes.writableEnded) {
        try {
          clientRes.end();
        } catch {
          // Ignore errors when ending already-closed stream
        }
      }
    });

    clientRes.on("error", (err: Error) => {
      log.error(
        `[${clientId}] Client connection error during Anthropic SSE platform transform: ${err.message}`
      );
      proxyRes.destroy();
    });

    proxyRes.on("end", () => {
      ctx.upstreamEndedNaturally = true;
      sseBuffer.flush();

      if (!ctx.clientDisconnected) {
        clientRes.end();
      }

      clientRes.off("close", onClientDisconnect);
      const totalDuration = Date.now() - ctx.startTime;
      const aborted = ctx.clientDisconnected && !ctx.upstreamEndedNaturally;

      task.streamCompleted = !aborted;
      this.responseLogger.logResponse(
        clientId,
        totalDuration,
        aborted ? 499 : status,
        ctx.responseChunks,
        aborted ? "Client disconnected" : undefined,
        this.upstreamLogBody(upstreamLog),
        ttfbForStreamLog(ctx, true),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );
      resolve({
        statusCode: aborted ? 499 : status,
        headers: responseHeaders,
        duration: totalDuration,
        responseBodyChunks: ctx.responseChunks,
        streamed: true,
        streamCompleted: task.streamCompleted,
        errorMessage: aborted ? "Client disconnected" : undefined,
      });
    });
  }

  /**
   * Handle SSE streaming response
   */
  private handleSSEResponse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, res: clientRes } = task;

    log.info(`[Perf:${clientId}] SSE streaming mode enabled`);

    // Write headers immediately
    clientRes!.writeHead(status, responseHeaders);

    // Pipe the response directly to client
    proxyRes.pipe(clientRes!);

    // Handle upstream errors during streaming
    proxyRes.on("error", (err: Error) => {
      log.error(`[${clientId}] SSE upstream error: ${err.message}`);
      if (!clientRes!.writableEnded) {
        try {
          clientRes!.end();
        } catch {
          // Ignore errors when ending already-closed stream
        }
      }
    });

    // Handle client errors during streaming
    clientRes!.on("error", (err: Error) => {
      log.error(`[${clientId}] Client connection error: ${err.message}`);
      proxyRes.destroy();
    });

    // Track streaming performance
    proxyRes.on("data", (chunk: Buffer) => {
      ctx.streamChunkCount++;
      ctx.streamTotalBytes += chunk.length;

      if (!ctx.upstreamTerminalSeen && chunkContainsTerminalMarker(chunk)) {
        ctx.upstreamTerminalSeen = true;
      }

      // Log first chunk (helps identify prefill delay)
      if (!ctx.firstChunkLogged) {
        ctx.firstChunkLogged = true;
        const firstChunkDelay = Date.now() - ctx.firstByteTime;
        log.info(
          `[Perf:${clientId}] FirstChunk: ${firstChunkDelay}ms after headers, ${chunk.length} bytes`
        );
      }

      // Log every 10 chunks or large chunks (>10KB)
      if (ctx.streamChunkCount % 10 === 0 || chunk.length > 10240) {
        const chunkDuration = Date.now() - ctx.startTime;
        log.info(
          `[Perf:${clientId}] Chunk#${ctx.streamChunkCount}: ${chunk.length} bytes, total: ${ctx.streamTotalBytes} bytes, elapsed: ${chunkDuration}ms`
        );
      }

      if (ctx.captureResponse) {
        ctx.responseChunks.push(chunk);
      }
    });

    proxyRes.on("end", () => {
      ctx.upstreamEndedNaturally = true;
      const totalDuration = Date.now() - ctx.startTime;
      const avgChunkSize =
        ctx.streamChunkCount > 0 ? Math.round(ctx.streamTotalBytes / ctx.streamChunkCount) : 0;

      // Clean up client disconnect listener
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }

      // Reaching `'end'` means upstream fully delivered the response. A late `'close'` from the
      // client (e.g. Codex tearing down right after `response.completed`) is not an abort and
      // must not be reported as 499.
      const aborted = ctx.clientDisconnected && !ctx.upstreamEndedNaturally;

      if (ctx.clientDisconnected) {
        log.info(
          `[Perf:${clientId}] StreamEnd (client closed after upstream finished): ${ctx.streamChunkCount} chunks, ${ctx.streamTotalBytes} bytes, total: ${totalDuration}ms`
        );
      } else {
        log.info(
          `[Perf:${clientId}] StreamEnd: ${ctx.streamChunkCount} chunks, ${ctx.streamTotalBytes} total bytes, avg ${avgChunkSize} bytes/chunk, total: ${totalDuration}ms`
        );
      }
      this.responseLogger.logResponse(
        clientId,
        totalDuration,
        aborted ? 499 : status,
        ctx.responseChunks,
        aborted ? "Client disconnected" : undefined,
        undefined,
        ttfbForStreamLog(ctx, true),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );
      if (!aborted) {
        task.streamCompleted = true;
      }
      resolve({
        statusCode: aborted ? 499 : status,
        headers: responseHeaders,
        duration: totalDuration,
        responseBodyChunks: ctx.responseChunks,
        streamed: true,
        streamCompleted: !aborted,
        errorMessage: aborted ? "Client disconnected" : undefined,
      });
    });
  }

  /**
   * Handle buffered (non-streaming) response
   */
  private handleBufferedResponse(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    status: number,
    responseHeaders: Record<string, string | string[]>,
    resolve: (value: ProxyResult) => void
  ): void {
    const { clientId, res: clientRes } = task;

    proxyRes.on("data", (chunk: Buffer) => {
      ctx.streamChunkCount++;
      ctx.streamTotalBytes += chunk.length;
      ctx.responseChunks.push(chunk);
    });

    proxyRes.on("end", () => {
      const totalDuration = Date.now() - ctx.startTime;

      // Clean up client disconnect listener
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }

      log.info(
        `[Perf:${clientId}] ResponseEnd: ${ctx.streamChunkCount} chunks, ${ctx.streamTotalBytes} total bytes, total: ${totalDuration}ms`
      );

      let outStatus = status;
      const outHeaders: Record<string, string | string[]> = { ...responseHeaders };

      // GET /models (list or single): convert shape only when entry path protocol differs from provider upstream wire
      const upstreamWireFmt: ApiSurface = isOpenAIType(task.provider.providerType)
        ? "openai"
        : "anthropic";
      const modelsCrossProtocolConversion =
        task.method === "GET" &&
        (isModelsListUpstreamPath(task.requestPath) ||
          isModelDetailUpstreamPath(task.requestPath)) &&
        outStatus === 200 &&
        (task.clientSurface === "openai" || task.clientSurface === "anthropic") &&
        task.clientSurface !== upstreamWireFmt &&
        ctx.responseChunks.length > 0;
      if (modelsCrossProtocolConversion) {
        try {
          const bodyStr = Buffer.concat(ctx.responseChunks).toString("utf-8");
          const parsed = JSON.parse(bodyStr) as Record<string, unknown>;
          const clientOpenaiUpstreamAnthropic =
            task.clientSurface === "openai" && upstreamWireFmt === "anthropic";
          const clientAnthropicUpstreamOpenai =
            task.clientSurface === "anthropic" && upstreamWireFmt === "openai";

          if (clientAnthropicUpstreamOpenai && isOpenAIModelsListJson(parsed)) {
            const anthropicList = convertOpenAIModelsToAnthropic(
              parsed as unknown as Parameters<typeof convertOpenAIModelsToAnthropic>[0]
            );
            ctx.responseChunks = [Buffer.from(JSON.stringify(anthropicList), "utf-8")];
            outHeaders["content-type"] = "application/json";
            if ("Content-Length" in outHeaders) {
              delete outHeaders["Content-Length"];
            }
            log.info(
              `[${clientId}] GET /models: entry anthropic vs OpenAI upstream; converted models list shape`
            );
          } else if (clientOpenaiUpstreamAnthropic && isAnthropicModelsListJson(parsed)) {
            const openaiList = convertAnthropicModelsToOpenAI(
              parsed as unknown as Parameters<typeof convertAnthropicModelsToOpenAI>[0]
            );
            ctx.responseChunks = [Buffer.from(JSON.stringify(openaiList), "utf-8")];
            outHeaders["content-type"] = "application/json";
            if ("Content-Length" in outHeaders) {
              delete outHeaders["Content-Length"];
            }
            log.info(
              `[${clientId}] GET /models: entry OpenAI vs Anthropic upstream; converted models list shape`
            );
          } else if (clientAnthropicUpstreamOpenai && isOpenAIModelEntryJson(parsed)) {
            const anthropicOne = convertOpenAISingleModelToAnthropic(
              parsed as unknown as Parameters<typeof convertOpenAISingleModelToAnthropic>[0]
            );
            ctx.responseChunks = [Buffer.from(JSON.stringify(anthropicOne), "utf-8")];
            outHeaders["content-type"] = "application/json";
            if ("Content-Length" in outHeaders) {
              delete outHeaders["Content-Length"];
            }
            log.info(
              `[${clientId}] GET /models/{id}: entry anthropic vs OpenAI upstream; converted model detail shape`
            );
          } else if (clientOpenaiUpstreamAnthropic && isAnthropicModelInfoJson(parsed)) {
            const openaiOne = convertAnthropicSingleModelToOpenAI(
              parsed as unknown as Parameters<typeof convertAnthropicSingleModelToOpenAI>[0]
            );
            ctx.responseChunks = [Buffer.from(JSON.stringify(openaiOne), "utf-8")];
            outHeaders["content-type"] = "application/json";
            if ("Content-Length" in outHeaders) {
              delete outHeaders["Content-Length"];
            }
            log.info(
              `[${clientId}] GET /models/{id}: entry OpenAI vs Anthropic upstream; converted model detail shape`
            );
          }
        } catch {
          /* parse failed — keep original */
        }
      }

      if (
        outStatus === 200 &&
        task.originalModel &&
        providerHasConfigurableModelMap(task.provider) &&
        ctx.responseChunks.length > 0 &&
        !(
          task.method === "GET" &&
          (isModelsListUpstreamPath(task.requestPath) ||
            isModelDetailUpstreamPath(task.requestPath))
        )
      ) {
        try {
          const bodyStr = Buffer.concat(ctx.responseChunks).toString("utf-8");
          const parsed = JSON.parse(bodyStr) as Record<string, unknown>;
          if (typeof parsed.model === "string" && parsed.model !== task.originalModel) {
            parsed.model = task.originalModel;
            ctx.responseChunks = [Buffer.from(JSON.stringify(parsed), "utf-8")];
            for (const k of Object.keys(outHeaders)) {
              if (k.toLowerCase() === "content-length") {
                delete outHeaders[k];
              }
            }
          }
        } catch {
          /* not JSON */
        }
      }

      // Cross-protocol: convert error response format to match client's expected API surface
      const upstreamWire: ApiSurface = isOpenAIType(task.provider.providerType)
        ? "openai"
        : "anthropic";
      if (
        outStatus >= 400 &&
        task.clientSurface !== upstreamWire &&
        ctx.responseChunks.length > 0
      ) {
        try {
          const errorBody = Buffer.concat(ctx.responseChunks).toString("utf-8");
          const parsed = JSON.parse(errorBody) as Record<string, unknown>;
          let wrappedError: string;
          if (task.clientSurface === "anthropic") {
            const message =
              ((parsed.error as Record<string, unknown>)?.message as string) ||
              (parsed.message as string) ||
              errorBody;
            const type = ((parsed.error as Record<string, unknown>)?.type as string) || "api_error";
            wrappedError = JSON.stringify({ type: "error", error: { type, message } });
          } else {
            const message =
              ((parsed.error as Record<string, unknown>)?.message as string) ||
              (parsed.message as string) ||
              errorBody;
            const type =
              ((parsed.error as Record<string, unknown>)?.type as string) || "server_error";
            wrappedError = JSON.stringify({ error: { type, message, code: String(outStatus) } });
          }
          const wrappedBuf = Buffer.from(wrappedError, "utf-8");
          ctx.responseChunks = [wrappedBuf];
          outHeaders["content-type"] = "application/json";
          log.info(
            `[${clientId}] Cross-protocol error format converted: ${upstreamWire} -> ${task.clientSurface}`
          );
        } catch {
          // Parse failed; keep original error body
        }
      }

      this.responseLogger.logResponse(
        clientId,
        totalDuration,
        outStatus,
        ctx.responseChunks,
        undefined,
        undefined,
        ttfbForStreamLog(ctx, false),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );
      resolve({
        statusCode: outStatus,
        headers: outHeaders,
        body: ctx.responseChunks.length > 0 ? Buffer.concat(ctx.responseChunks) : undefined,
        duration: totalDuration,
        responseBodyChunks: ctx.responseChunks,
      });
    });
  }

  /**
   * Setup error and timeout handlers for the request
   */
  private setupErrorHandlers(
    proxyReq: http.ClientRequest,
    task: RequestTask,
    ctx: ExecutionContext,
    onClientDisconnect: () => void,
    abortController: AbortController,
    abortSignal: AbortSignal,
    attempt: number,
    maxRetries: number,
    resolve: (value: ProxyResult) => void,
    reject: (reason: unknown) => void
  ): void {
    const { clientId, provider, res: clientRes } = task;

    proxyReq.on("error", (err: NodeJS.ErrnoException) => {
      const duration = Date.now() - ctx.startTime;

      // Clean up client disconnect listener
      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }

      if (ctx.upstreamTimedOut) {
        return;
      }

      // Check if aborted by client disconnect
      if (abortSignal.aborted) {
        // The upstream had already streamed its terminal SSE event before the client closed —
        // the response is logically complete, just the tail TCP FIN never reached us.
        // Record as success so dashboards/queues don't treat well-formed completions as 499.
        if (ctx.upstreamTerminalSeen) {
          log.info(
            `[${clientId}] Client closed after upstream terminal event (${duration}ms) — recording as success`
          );
          this.responseLogger.logResponse(
            clientId,
            duration,
            200,
            ctx.responseChunks,
            undefined,
            undefined,
            ttfbForStreamLog(ctx, true),
            undefined,
            ctx.responseHeadersMasked,
            computeTiming(ctx, task)
          );
          resolve({
            statusCode: 200,
            headers: {},
            duration,
            streamed: true,
            streamCompleted: true,
            responseBodyChunks: ctx.responseChunks,
          });
          return;
        }

        log.info(`[${clientId}] Request aborted (client disconnect) after ${duration}ms`);
        this.responseLogger.logResponse(
          clientId,
          duration,
          499,
          ctx.responseChunks,
          "Client disconnected",
          undefined,
          ttfbForStreamLog(ctx, false),
          undefined,
          ctx.responseHeadersMasked,
          computeTiming(ctx, task)
        );
        resolve({
          statusCode: 499,
          headers: {},
          duration,
          errorMessage: "Client disconnected",
        });
        return;
      }

      // Headers already reached us. Retrying would replay bytes the client has seen,
      // and a response-only 'aborted' may never hit this handler. Settle the attempt.
      if (ctx.firstByteTime > 0) {
        this.finishUpstreamTerminal(undefined, task, ctx, err, resolve);
        return;
      }

      // Retry on connection-phase errors
      if (attempt < maxRetries && err.code && RETRYABLE_CODES.includes(err.code)) {
        log.warn(
          `Proxy connection error to ${provider.id} (attempt ${attempt}/${maxRetries}): ${err.message}, retrying in ${attempt}s...`
        );

        // Clean up listeners before retry
        if (clientRes) {
          clientRes.off("close", onClientDisconnect);
        }

        ctx.retryPending = true;
        setTimeout(() => {
          if (this.executeFn) {
            this.executeFn({ ...task, attempt: attempt + 1 })
              .then(resolve)
              .catch(reject);
          } else {
            reject(new Error(`Proxy error: ${err.message} (no retry handler)`));
          }
        }, 1000 * attempt);
        return;
      }

      log.error(`Proxy error to ${provider.id} (${duration}ms): ${err.message}`);
      this.responseLogger.logResponse(
        clientId,
        duration,
        0,
        ctx.responseChunks,
        err.message,
        undefined,
        undefined,
        undefined,
        undefined,
        computeTiming(ctx, task)
      );
      reject(new Error(`Proxy error: ${err.message}`));
    });

    proxyReq.on("timeout", () => {
      if (ctx.upstreamTimedOut || ctx.clientDisconnected) {
        return;
      }
      ctx.upstreamTimedOut = true;
      const duration = Date.now() - ctx.startTime;
      const idleSeconds = Math.round(ctx.upstreamTimeoutMs / 1000);
      const message = `Upstream idle timeout: no data from ${provider.id} for ${idleSeconds}s`;
      log.error(`[${clientId}] ${message} (elapsed ${duration}ms)`);

      if (clientRes) {
        clientRes.off("close", onClientDisconnect);
      }

      abortController.abort();
      resolve(this.finishWithUpstreamTimeout(task, ctx, message, duration));
    });
  }

  /**
   * `end` is the only settle point in most response handlers. Abort/destroy emits `error` then
   * `close` and never `end`, which used to leave the executor promise pending and the queue
   * worker leased forever. Settle once on a microtask so a synchronous idle-timeout `resolve`
   * (which aborts first) still wins.
   */
  private attachUpstreamTerminalFallback(
    proxyRes: UpstreamResponse,
    task: RequestTask,
    ctx: ExecutionContext,
    isSettled: () => boolean,
    settle: (value: ProxyResult) => void
  ): void {
    let terminalError: Error | undefined;
    const schedule = (err?: Error): void => {
      if (err) {
        terminalError = err;
      }
      queueMicrotask(() => {
        if (isSettled() || ctx.upstreamTimedOut || ctx.retryPending || ctx.terminalSettled) {
          return;
        }
        this.finishUpstreamTerminal(proxyRes, task, ctx, terminalError, settle);
      });
    };
    proxyRes.on("error", (err: Error) => schedule(err));
    proxyRes.on("close", () => schedule());
  }

  /** Record an upstream terminal event that no response handler settled. */
  private finishUpstreamTerminal(
    proxyRes: UpstreamResponse | undefined,
    task: RequestTask,
    ctx: ExecutionContext,
    err: Error | undefined,
    settle: (value: ProxyResult) => void
  ): void {
    if (ctx.terminalSettled || ctx.upstreamTimedOut) {
      return;
    }

    const { clientId, res: clientRes, clientSurface } = task;
    const clientGone = ctx.clientDisconnected;
    const status = clientGone ? 499 : 502;
    const message = clientGone
      ? "Client disconnected"
      : `Upstream stream error: ${err?.message ?? "closed"}`;
    const code = clientGone ? "client_disconnected" : "upstream_error";
    const duration = Date.now() - ctx.startTime;
    task.streamCompleted = false;

    const headersSent = Boolean(clientRes?.headersSent);
    if (clientRes && headersSent && !clientRes.writableEnded) {
      try {
        proxyRes?.unpipe(clientRes);
      } catch {
        // Not piped, or the destination is already gone.
      }
      try {
        const contentType = String(clientRes.getHeader("content-type") ?? "");
        if (/text\/event-stream/i.test(contentType)) {
          this.writeClientStreamForLog(
            clientRes,
            formatClientSseError(clientSurface, status, message, code),
            ctx
          );
        }
        clientRes.end();
      } catch {
        // Client socket already closed.
      }
    }

    log.error(`[${clientId}] Upstream response closed without a settled result: ${message}`);

    if (headersSent) {
      this.responseLogger.logResponse(
        clientId,
        duration,
        status,
        ctx.responseChunks,
        message,
        undefined,
        ttfbForStreamLog(ctx, true),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );
      settle({
        statusCode: status,
        headers: {},
        duration,
        streamed: true,
        streamCompleted: false,
        responseBodyChunks: ctx.responseChunks,
        errorMessage: message,
      });
      return;
    }

    const body = formatClientJsonError(clientSurface, message, code);
    const chunks = [Buffer.from(body, "utf-8")];
    this.responseLogger.logResponse(
      clientId,
      duration,
      status,
      chunks,
      message,
      undefined,
      undefined,
      undefined,
      ctx.responseHeadersMasked,
      computeTiming(ctx, task)
    );
    settle({
      statusCode: status,
      headers: { "content-type": "application/json" },
      body,
      duration,
      responseBodyChunks: chunks,
      errorMessage: message,
    });
  }

  /**
   * Upstream went silent past `concurrency.upstreamTimeout`. Before any client bytes: 504 JSON in
   * the client protocol. Mid-stream: append a protocol error frame and end the client stream.
   */
  private finishWithUpstreamTimeout(
    task: RequestTask,
    ctx: ExecutionContext,
    message: string,
    duration: number
  ): ProxyResult {
    const { clientId, res: clientRes, clientSurface } = task;
    const status = 504;
    const code = "upstream_timeout";

    if (clientRes && clientRes.headersSent) {
      const contentType = String(clientRes.getHeader("content-type") ?? "");
      if (!clientRes.writableEnded) {
        if (/text\/event-stream/i.test(contentType)) {
          this.writeClientStreamForLog(
            clientRes,
            formatClientSseError(clientSurface, status, message, code),
            ctx
          );
        }
        clientRes.end();
      }
      this.responseLogger.logResponse(
        clientId,
        duration,
        status,
        ctx.responseChunks,
        message,
        undefined,
        ttfbForStreamLog(ctx, true),
        undefined,
        ctx.responseHeadersMasked,
        computeTiming(ctx, task)
      );
      return {
        statusCode: status,
        headers: {},
        duration,
        streamed: true,
        streamCompleted: false,
        responseBodyChunks: ctx.responseChunks,
        errorMessage: message,
      };
    }

    const body = formatClientJsonError(clientSurface, message, code);
    const chunks = [Buffer.from(body, "utf-8")];
    this.responseLogger.logResponse(
      clientId,
      duration,
      status,
      chunks,
      message,
      undefined,
      undefined,
      undefined,
      ctx.responseHeadersMasked,
      computeTiming(ctx, task)
    );
    return {
      statusCode: status,
      headers: { "content-type": "application/json" },
      body,
      duration,
      responseBodyChunks: chunks,
      errorMessage: message,
    };
  }
}
