/**
 * Probe whether an OpenAI-compatible upstream accepts Chat Completions, Responses, or both.
 */

/* eslint-disable @typescript-eslint/naming-convention -- upstream JSON bodies and HTTP header names */

import * as http from "http";
import { isProviderType, type Provider } from "../types";
import { isOpenAIType } from "../converter";
import { BodyProcessor } from "../server/request/bodyProcessor";
import type { RoutingContext } from "../server/request/context";
import { resolveInboundClientSurface } from "../server/request/apiSurfaceDetector";
import { resolveUpstreamPath } from "../server/request/routerStage";
import { buildProviderTargetUrl, prepareProviderHeaders } from "../server/router";
import { Logger } from "../utils/logger";
import { parseJsonBody, sendJson } from "./httpJson";
import {
  probeAccessIssue,
  resolveWizardApiKey,
  snapshotToTempProvider,
  type WizardEndpointVariantInput,
} from "./wizardUpstream";

const log = Logger.getInstance();
const REQUEST_TIMEOUT_MS = 20_000;
/** Claude Code-shaped inbound so conversion and model rules match a real request. */
const DETECT_CLIENT_PATH = "/anthropic/v1/messages";
/** Enough for GPT-5.6 Chat and Azure Responses (`max_output_tokens` minimum 16). */
const DETECT_MAX_TOKENS = 16;
const FETCH_SKIP_HEADERS = new Set([
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "te",
]);
const bodyProcessor = new BodyProcessor();

export type ProtocolDetectStatus = "supported" | "unsupported" | "inconclusive";

export interface ProtocolDetectEndpointResult {
  status: ProtocolDetectStatus;
  httpStatus?: number;
  reason?: string;
}

export interface ProtocolDetectResponse {
  ok: true;
  modelId: string;
  chat: ProtocolDetectEndpointResult;
  responses: ProtocolDetectEndpointResult;
}

export interface ProtocolDetectBody {
  apiKey?: string;
  providerId?: string;
  modelId: string;
  variant: WizardEndpointVariantInput;
}

export type ProtocolDetectFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: Buffer; signal: AbortSignal }
) => Promise<Response>;

function looksLikeHtml(contentType: string | null, body: string): boolean {
  return Boolean(contentType?.toLowerCase().includes("text/html")) || /^\s*</.test(body);
}

function messageOf(body: string): string {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const err = parsed.error;
    if (typeof err === "string") {
      return err;
    }
    if (
      err &&
      typeof err === "object" &&
      typeof (err as { message?: unknown }).message === "string"
    ) {
      return (err as { message: string }).message;
    }
    if (typeof parsed.message === "string") {
      return parsed.message;
    }
  } catch {
    /* plain text */
  }
  return body;
}

function isChatShape(body: string): boolean {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    return parsed.object === "chat.completion" || Array.isArray(parsed.choices);
  } catch {
    return false;
  }
}

function isResponsesShape(body: string): boolean {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    return parsed.object === "response" || Array.isArray(parsed.output);
  } catch {
    return false;
  }
}

function unknownModel(message: string): boolean {
  return (
    /model/i.test(message) && /not found|does not exist|unknown|invalid|not exist/i.test(message)
  );
}

function missingEndpoint(
  status: number,
  message: string,
  contentType: string | null,
  body: string
): boolean {
  if (status !== 404 && status !== 405) {
    return false;
  }
  if (
    unknownModel(message) &&
    !/no route|not found:|cannot post|unknown path|404 page/i.test(message)
  ) {
    return false;
  }
  return (
    looksLikeHtml(contentType, body) ||
    status === 405 ||
    !unknownModel(message) ||
    /route|path|endpoint/i.test(message)
  );
}

/** Classify one probe reply. Exported for unit tests. */
export function classifyProtocolProbe(input: {
  wire: "chat" | "responses";
  status: number;
  contentType: string | null;
  body: string;
}): ProtocolDetectEndpointResult {
  const { wire, status, contentType, body } = input;
  const accessIssue = probeAccessIssue(status, body);
  if (accessIssue) {
    return { status: "inconclusive", httpStatus: status, reason: accessIssue };
  }
  if (status >= 500 || status === 0) {
    return { status: "inconclusive", httpStatus: status, reason: "upstream" };
  }
  const message = messageOf(body);
  if (status === 404 && unknownModel(message) && !looksLikeHtml(contentType, body)) {
    return { status: "inconclusive", httpStatus: status, reason: "model" };
  }
  if (status === 400 && unknownModel(message)) {
    return { status: "inconclusive", httpStatus: status, reason: "model" };
  }
  if (missingEndpoint(status, message, contentType, body) || looksLikeHtml(contentType, body)) {
    return { status: "unsupported", httpStatus: status, reason: "missing_endpoint" };
  }
  if (
    /does not support (the )?(chat|responses)|unsupported.*(chat|responses|endpoint|path)|unknown.*(endpoint|path)|no route|cannot post/i.test(
      message
    )
  ) {
    return { status: "unsupported", httpStatus: status, reason: "unsupported" };
  }
  if (status >= 200 && status < 300) {
    const shaped = wire === "chat" ? isChatShape(body) : isResponsesShape(body);
    if (shaped) {
      return { status: "supported", httpStatus: status };
    }
    return { status: "inconclusive", httpStatus: status, reason: "shape" };
  }
  if (status === 400 || status === 422) {
    return { status: "inconclusive", httpStatus: status, reason: "bad_request" };
  }
  return { status: "inconclusive", httpStatus: status, reason: "unknown" };
}

function snapshotProvider(variant: WizardEndpointVariantInput, apiKey: string): Provider {
  return snapshotToTempProvider(
    {
      ...variant,
      id: variant.id.trim() || "protocol-detect",
      name: (variant.name || variant.id).trim() || "protocol-detect",
    },
    apiKey
  );
}

function providerForWire(provider: Provider, wire: "chat" | "responses"): Provider {
  return {
    ...provider,
    providerType: wire === "chat" ? "openai_chat" : "openai_responses",
  };
}

function detectProbeBody(modelId: string): Buffer {
  return Buffer.from(
    JSON.stringify({
      model: modelId,
      max_tokens: DETECT_MAX_TOKENS,
      messages: [{ role: "user", content: "hi" }],
      stream: false,
    }),
    "utf-8"
  );
}

function clientHeadersForDetect(provider: Provider, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
    "anthropic-version": "2023-06-01",
  };
  if (provider.mode === "passthrough") {
    const authHeader = (provider.authHeader || "authorization").toLowerCase();
    if (authHeader === "authorization") {
      headers.authorization = `Bearer ${apiKey}`;
    } else if (authHeader === "x-api-key") {
      headers["x-api-key"] = apiKey;
    } else if (provider.authHeader) {
      headers[provider.authHeader] = apiKey;
    }
  } else {
    headers["x-api-key"] = "ccrelay-protocol-detect";
    headers.authorization = "Bearer ccrelay-protocol-detect";
  }
  return headers;
}

function buildDetectRouting(provider: Provider, apiKey: string): RoutingContext {
  const method = "POST";
  const path = DETECT_CLIENT_PATH;
  const clientHeaders = clientHeadersForDetect(provider, apiKey);
  const headers = prepareProviderHeaders(clientHeaders, provider);
  const targetPath = resolveUpstreamPath(method, path);
  const targetUrl = buildProviderTargetUrl(targetPath, provider);
  return {
    blocked: false,
    method,
    path,
    provider,
    clientHeaders,
    headers,
    targetUrl,
    targetPath,
    targetQuery: "",
    isRouted: false,
    isOpenAIProvider: isOpenAIType(provider.providerType),
    clientSurface: resolveInboundClientSurface(method, path, provider),
  };
}

function headersForFetch(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!FETCH_SKIP_HEADERS.has(key.toLowerCase())) {
      out[key] = value;
    }
  }
  return out;
}

async function probeOne(
  provider: Provider,
  apiKey: string,
  modelId: string,
  wire: "chat" | "responses",
  fetchImpl: ProtocolDetectFetch,
  signal: AbortSignal
): Promise<ProtocolDetectEndpointResult> {
  const probeProvider = providerForWire(provider, wire);
  const routing = buildDetectRouting(probeProvider, apiKey);
  const processed = bodyProcessor.process(detectProbeBody(modelId), routing, false);
  if (processed.toolError) {
    return { status: "unsupported", reason: "unsupported" };
  }
  const url = routing.targetUrl;
  const headers = headersForFetch(routing.headers);
  try {
    const res = await fetchImpl(url, { method: "POST", headers, body: processed.body, signal });
    const text = await res.text();
    return classifyProtocolProbe({
      wire,
      status: res.status,
      contentType: res.headers.get("content-type"),
      body: text,
    });
  } catch (err) {
    const timeout = err instanceof Error && err.name === "AbortError";
    return { status: "inconclusive", reason: timeout ? "timeout" : "network" };
  }
}

export async function executeProtocolDetect(
  body: ProtocolDetectBody,
  apiKey: string,
  fetchImpl: ProtocolDetectFetch = (url, init) =>
    fetch(url, { method: init.method, headers: init.headers, body: init.body, signal: init.signal })
): Promise<ProtocolDetectResponse> {
  const provider = snapshotProvider(body.variant, apiKey);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
  try {
    const [chat, responses] = await Promise.all([
      probeOne(provider, apiKey, body.modelId, "chat", fetchImpl, ac.signal),
      probeOne(provider, apiKey, body.modelId, "responses", fetchImpl, ac.signal),
    ]);
    log.info(
      `[wizard/protocol-detect] model=${body.modelId} chat=${chat.status} responses=${responses.status}`
    );
    return { ok: true, modelId: body.modelId, chat, responses };
  } finally {
    clearTimeout(timer);
  }
}

export async function handleProtocolDetect(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  try {
    const body = await parseJsonBody<ProtocolDetectBody>(req);
    const apiKey = resolveWizardApiKey(body.apiKey, body.providerId);
    if (
      !apiKey ||
      !body.modelId ||
      !body.variant?.baseUrl ||
      !isProviderType(body.variant.providerType)
    ) {
      sendJson(res, 400, { error: "Missing apiKey, modelId, or variant" });
      return;
    }
    if (!isOpenAIType(body.variant.providerType)) {
      sendJson(res, 400, { error: "Protocol detection applies to OpenAI provider types" });
      return;
    }
    const result = await executeProtocolDetect({ ...body, apiKey }, apiKey);
    const serialized = JSON.stringify(result);
    if (serialized.includes(apiKey)) {
      sendJson(res, 500, { error: "Internal server error" });
      return;
    }
    sendJson(res, 200, result);
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : "Internal server error" });
  }
}
