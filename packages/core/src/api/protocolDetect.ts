/**
 * Probe whether an OpenAI-compatible upstream accepts Chat Completions, Responses, or both.
 */

/* eslint-disable @typescript-eslint/naming-convention -- upstream JSON bodies and HTTP header names */

import * as http from "http";
import { isProviderType, type Provider } from "../types";
import { parseProvider } from "../config/provider-utils";
import { isOpenAIType } from "../converter";
import { applyModelMapping } from "../server/request/modelMapping";
import { prepareProviderHeaders } from "../server/router";
import { Logger } from "../utils/logger";
import { parseJsonBody, sendJson } from "./httpJson";
import { resolveWizardApiKey, type WizardEndpointVariantInput } from "./wizardUpstream";

const log = Logger.getInstance();
const REQUEST_TIMEOUT_MS = 20_000;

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

function trimTrailingSlash(s: string): string {
  return s.replace(/\/+$/, "");
}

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
  if (status === 401 || status === 403) {
    return { status: "inconclusive", httpStatus: status, reason: "auth" };
  }
  if (status === 429) {
    return { status: "inconclusive", httpStatus: status, reason: "rate_limit" };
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
    /does not support|not supported|unsupported.*(chat|responses)|unknown.*(endpoint|path)/i.test(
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
  const id = variant.id.trim() || "protocol-detect";
  return parseProvider(id, {
    name: (variant.name || id).trim() || id,
    baseUrl: variant.baseUrl.trim(),
    mode: variant.mode ?? "inject",
    providerType: variant.providerType,
    apiKey,
    authHeader: variant.authHeader,
    modelMap: variant.modelMap,
    vlModelMap: variant.vlModelMap,
    ...(variant.modelMappingEnabled !== undefined
      ? { modelMappingEnabled: variant.modelMappingEnabled }
      : {}),
    headers: variant.headers,
    enabled: true,
  });
}

function headersForFetch(headers: Record<string, string>): Record<string, string> {
  const skip = new Set(["host", "content-length", "transfer-encoding", "connection", "keep-alive"]);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!skip.has(key.toLowerCase())) {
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
  const path = wire === "chat" ? "/chat/completions" : "/responses";
  const url = `${trimTrailingSlash(provider.baseUrl)}${path}`;
  const raw =
    wire === "chat"
      ? {
          model: modelId,
          messages: [{ role: "user", content: "hi" }],
          max_tokens: 8,
          stream: false,
        }
      : { model: modelId, input: "hi", max_output_tokens: 8, stream: false };
  const mapped = applyModelMapping(Buffer.from(JSON.stringify(raw), "utf-8"), provider);
  const clientHeaders: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
  };
  if (provider.mode === "passthrough") {
    clientHeaders.authorization = `Bearer ${apiKey}`;
  } else {
    clientHeaders.authorization = "Bearer ccrelay-protocol-detect";
  }
  const headers = headersForFetch(prepareProviderHeaders(clientHeaders, provider));
  try {
    const res = await fetchImpl(url, { method: "POST", headers, body: mapped, signal });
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
