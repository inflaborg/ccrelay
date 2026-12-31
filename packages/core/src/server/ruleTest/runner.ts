/**
 * Platform-rule batch test runner: build, dedupe, fetch, replay, recommend.
 */

/* eslint-disable @typescript-eslint/naming-convention -- HTTP header names */

import { createHash } from "crypto";
import type { Provider, ResponsesRequestEcho } from "../../types";
import { parseProvider } from "../../config/provider-utils";
import { isOpenAIType } from "../../converter";
import {
  detectPlatformRuleId,
  platformRulesForProviderType,
  resolveAutomaticPlatformRule,
  type PlatformRuleSetting,
} from "../../shared/platformRules";
import type { WizardEndpointVariantInput } from "../../api/wizardUpstream";
import { BodyProcessor } from "../request/bodyProcessor";
import type { RoutingContext } from "../request/context";
import { resolveInboundClientSurface } from "../request/apiSurfaceDetector";
import { resolveUpstreamPath } from "../request/routerStage";
import { buildProviderTargetUrl, prepareProviderHeaders } from "../router";
import { Logger } from "../../utils/logger";
import {
  buildChatCase,
  buildToolsCase,
  buildChatWebSearchCase,
  buildCodexToolsCase,
  buildWebSearchCase,
  convertUpstreamForClient,
  defaultIncludeWebSearch,
  httpStatusToCaseStatus,
  judgeChat,
  judgeTools,
  judgeWebSearch,
  outboundDroppedEffort,
  outboundDroppedTools,
  type BuiltCase,
} from "./cases";
import { detectResponseFingerprint } from "./fingerprint";
import { recommendPlatformRule } from "./recommend";
import { runStreamCheck } from "./streamCheck";
import type { RuleCaseResult, RuleScore, RuleTestEvent, RuleTestRequest } from "./types";

const log = Logger.getInstance();

export const RULE_TEST_REQUEST_TIMEOUT_MS = 30_000;
export const RULE_TEST_TOTAL_TIMEOUT_MS = 120_000;
export const RULE_TEST_MAX_UPSTREAM = 64;
export const RULE_TEST_CONCURRENCY = 3;

const FETCH_SKIP_HEADERS = new Set([
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "te",
]);

const bodyProcessor = new BodyProcessor();

export type RuleTestFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: Buffer; signal: AbortSignal }
) => Promise<Response>;

export interface RuleTestRunOptions {
  fetchImpl?: RuleTestFetch;
  signal?: AbortSignal;
  onEvent?: (event: RuleTestEvent) => void;
  /** Test override for the upstream request cap. */
  maxUpstream?: number;
  /** Skip the live ProxyExecutor stream check (unit tests that mock fetch). */
  skipStreamCheck?: boolean;
  /** Ignore hostname matching when ranking, to simulate an enterprise domain. */
  ignoreHostname?: boolean;
}

interface StoredResponse {
  status: number;
  contentType: string | null;
  body: string;
  retryAfterMs?: number;
}

interface PreparedRequest {
  rule: PlatformRuleSetting;
  built: BuiltCase;
  provider: Provider;
  routing: RoutingContext;
  outboundBody: Buffer;
  inboundHadTools: boolean;
  upstreamWire?: "anthropic" | "chat" | "responses";
  originalResponsesEcho?: ResponsesRequestEcho;
  skipReason?: string;
}

function snapshotProvider(
  variant: WizardEndpointVariantInput,
  apiKey: string,
  rule: PlatformRuleSetting
): Provider {
  const id = variant.id.trim() || "rule-test";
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
    useCustomModelsList: variant.useCustomModelsList === true,
    ...(variant.useCustomModelsList === true
      ? { customModelsList: variant.customModelsList ?? [] }
      : {}),
    ...(variant.openaiCompat !== undefined ? { openaiCompat: variant.openaiCompat } : {}),
    platformRule: rule,
    ...(variant.singleLeadingSystem === true ? { singleLeadingSystem: true } : {}),
    enabled: true,
  });
}

function clientHeaders(provider: Provider, apiKey: string): Record<string, string> {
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
    headers["x-api-key"] = "ccrelay-rule-test";
    headers.authorization = "Bearer ccrelay-rule-test";
  }
  return headers;
}

function buildRouting(provider: Provider, apiKey: string, clientPath: string): RoutingContext {
  const method = "POST";
  const headersIn = clientHeaders(provider, apiKey);
  const headers = prepareProviderHeaders(headersIn, provider);
  const targetPath = resolveUpstreamPath(method, clientPath);
  return {
    blocked: false,
    method,
    path: clientPath,
    provider,
    clientHeaders: headersIn,
    headers,
    targetUrl: buildProviderTargetUrl(targetPath, provider),
    targetPath,
    targetQuery: "",
    isRouted: false,
    isOpenAIProvider: isOpenAIType(provider.providerType),
    clientSurface: resolveInboundClientSurface(method, clientPath, provider),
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

function ensureAnthropicMaxTokens(body: Buffer, targetPath: string): Buffer {
  if (targetPath !== "/v1/messages" || !body.length) {
    return body;
  }
  try {
    const data = JSON.parse(body.toString("utf-8")) as Record<string, unknown>;
    if (typeof data.max_tokens === "number" && data.max_tokens > 0) {
      return body;
    }
    data.max_tokens = 4096;
    return Buffer.from(JSON.stringify(data), "utf-8");
  } catch {
    return body;
  }
}

function dedupeKey(method: string, targetUrl: string, body: Buffer): string {
  return createHash("sha256")
    .update(method)
    .update("\n")
    .update(targetUrl)
    .update("\n")
    .update(body)
    .digest("hex");
}

function maskSecrets(text: string, apiKey: string): string {
  let out = text;
  if (apiKey) {
    out = out.split(apiKey).join("***");
  }
  return out.slice(0, 300);
}

function looksLikeHtml(contentType: string | null, body: string): boolean {
  return Boolean(contentType?.toLowerCase().includes("text/html")) || /^\s*</.test(body);
}

function familyHint(modelId: string): PlatformRuleSetting | undefined {
  const id = modelId.toLowerCase();
  if (id.includes("longcat")) {
    return "longcat";
  }
  if (id.includes("deepseek")) {
    return "deepseek";
  }
  if (id.includes("minimax")) {
    return "minimax";
  }
  if (id.includes("gemini")) {
    return "gemini";
  }
  if (id.includes("mimo")) {
    return "xiaomimimo";
  }
  if (id.includes("glm")) {
    return "glm";
  }
  if (id.includes("grok")) {
    return "xai";
  }
  return undefined;
}

function candidatesFor(
  providerType: WizardEndpointVariantInput["providerType"]
): PlatformRuleSetting[] {
  return [...platformRulesForProviderType(providerType).map(entry => entry.id), "none"];
}

function emit(options: RuleTestRunOptions, event: RuleTestEvent): void {
  options.onEvent?.(event);
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await worker(items[index]);
    }
  }
  const n = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: n }, () => run()));
  return out;
}

export async function runRuleTest(
  request: RuleTestRequest,
  apiKey: string,
  options: RuleTestRunOptions = {}
): Promise<RuleTestEvent> {
  const fetchImpl: RuleTestFetch =
    options.fetchImpl ??
    ((url, init) =>
      fetch(url, {
        method: init.method,
        headers: init.headers,
        body: init.body,
        signal: init.signal,
      }));
  const parent = options.signal ?? new AbortController().signal;
  const started = Date.now();
  const deadline = started + RULE_TEST_TOTAL_TIMEOUT_MS;
  let upstreamCount = 0;
  let concurrency = RULE_TEST_CONCURRENCY;
  const maxUpstream = options.maxUpstream ?? RULE_TEST_MAX_UPSTREAM;

  const variant = request.variant;
  const modelId = request.modelId.trim();
  const candidates = candidatesFor(variant.providerType);
  const includeWebSearch = defaultIncludeWebSearch(variant.providerType, request.includeWebSearch);

  const finish = (event: Extract<RuleTestEvent, { type: "done" }>): RuleTestEvent => {
    emit(options, event);
    return event;
  };

  if (!variant.baseUrl.trim() || !apiKey || !modelId) {
    return finish({ type: "done", outcome: "unreachable", reasons: ["missing_fields"] });
  }

  const autoResolved = resolveAutomaticPlatformRule(variant.baseUrl, variant.openaiCompat);
  const autoRule: PlatformRuleSetting = autoResolved ?? "none";

  emit(options, { type: "start", candidates, requestCount: 0 });

  const cases: BuiltCase[] = [
    buildChatCase(modelId, variant.providerType === "anthropic"),
    buildToolsCase(modelId, variant.providerType),
  ];
  if (includeWebSearch) {
    cases.push(buildWebSearchCase(modelId));
    if (variant.providerType !== "anthropic") {
      cases.push(buildChatWebSearchCase(modelId));
    }
  }
  if (variant.providerType !== "anthropic") {
    cases.push(buildCodexToolsCase(modelId));
  }

  const prepared: PreparedRequest[] = [];
  for (const rule of candidates) {
    for (const built of cases) {
      const provider = snapshotProvider(variant, apiKey, rule);
      const routing = buildRouting(provider, apiKey, built.clientPath);
      const inbound = Buffer.from(JSON.stringify(built.inbound), "utf-8");
      const processed = bodyProcessor.process(inbound, routing, false);
      const outboundBody = ensureAnthropicMaxTokens(processed.body, routing.targetPath);
      const searchCase = built.id === "web_search" || built.id === "chat_web_search";
      const needsResponses =
        variant.providerType === "openai_chat" &&
        searchCase &&
        (rule === "xai" || rule === "azure-openai");
      prepared.push({
        rule,
        built,
        provider,
        routing,
        outboundBody,
        inboundHadTools: Array.isArray(built.inbound.tools),
        upstreamWire: processed.upstreamWire,
        originalResponsesEcho: processed.originalResponsesEcho,
        ...(processed.toolError
          ? { skipReason: "tools_need_responses" }
          : needsResponses
            ? { skipReason: "needs_responses" }
            : {}),
      });
    }
  }

  const unique = new Map<string, PreparedRequest>();
  for (const item of prepared) {
    if (item.skipReason) {
      continue;
    }
    const key = dedupeKey("POST", item.routing.targetUrl, item.outboundBody);
    if (!unique.has(key)) {
      unique.set(key, item);
    }
  }

  const probeProvider = snapshotProvider(variant, apiKey, "none");
  const probeRouting = buildRouting(probeProvider, apiKey, "/anthropic/v1/messages");
  const probeInbound = Buffer.from(
    JSON.stringify({
      model: modelId,
      max_tokens: 16,
      messages: [{ role: "user", content: "hi" }],
      stream: false,
    }),
    "utf-8"
  );
  const probeProcessed = bodyProcessor.process(probeInbound, probeRouting, false);
  const probeBody = ensureAnthropicMaxTokens(probeProcessed.body, probeRouting.targetPath);

  async function sendOnce(
    url: string,
    headers: Record<string, string>,
    body: Buffer
  ): Promise<StoredResponse> {
    if (parent.aborted) {
      throw new Error("cancelled");
    }
    if (Date.now() > deadline) {
      throw new Error("timeout");
    }
    if (upstreamCount >= maxUpstream) {
      throw new Error("request_cap");
    }
    upstreamCount += 1;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), RULE_TEST_REQUEST_TIMEOUT_MS);
    const onParent = (): void => ac.abort();
    parent.addEventListener("abort", onParent);
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers,
        body,
        signal: ac.signal,
      });
      const text = await res.text();
      const retryAfter = res.headers.get("retry-after");
      let retryAfterMs: number | undefined;
      if (retryAfter) {
        const seconds = Number(retryAfter);
        if (Number.isFinite(seconds)) {
          retryAfterMs = Math.min(5000, Math.max(0, seconds * 1000));
        }
      }
      return {
        status: res.status,
        contentType: res.headers.get("content-type"),
        body: text,
        retryAfterMs,
      };
    } finally {
      clearTimeout(timer);
      parent.removeEventListener("abort", onParent);
    }
  }

  async function sendWithRetry(
    url: string,
    headers: Record<string, string>,
    body: Buffer
  ): Promise<StoredResponse> {
    try {
      const first = await sendOnce(url, headers, body);
      if (first.status !== 429) {
        return first;
      }
      concurrency = 1;
      const wait = first.retryAfterMs ?? 1000;
      await new Promise(resolve => setTimeout(resolve, wait));
      return await sendOnce(url, headers, body);
    } catch (err) {
      if (parent.aborted) {
        throw err;
      }
      return {
        status: 0,
        contentType: null,
        body: err instanceof Error ? err.message : String(err),
      };
    }
  }

  let probe: StoredResponse;
  try {
    probe = await sendWithRetry(
      probeRouting.targetUrl,
      headersForFetch(probeRouting.headers),
      probeBody
    );
  } catch {
    return finish({ type: "done", outcome: "unreachable", reasons: ["cancelled"] });
  }

  const probeAuthFailure =
    probe.status === 401 ||
    probe.status === 403 ||
    (probe.status === 400 && /api key|unauthorized|invalid.?key/i.test(probe.body));
  if (
    probe.status === 0 ||
    probeAuthFailure ||
    probe.status === 404 ||
    looksLikeHtml(probe.contentType, probe.body)
  ) {
    return finish({
      type: "done",
      outcome: "unreachable",
      reasons: [
        probeAuthFailure
          ? "auth"
          : looksLikeHtml(probe.contentType, probe.body)
            ? "html"
            : "network",
      ],
    });
  }

  const stored = new Map<string, StoredResponse>();
  const uniqueItems = [...unique.entries()];
  try {
    await mapPool(uniqueItems, concurrency, async ([key, item]) => {
      const response = await sendWithRetry(
        item.routing.targetUrl,
        headersForFetch(item.routing.headers),
        item.outboundBody
      );
      stored.set(key, response);
      return response;
    });
  } catch {
    return finish({ type: "done", outcome: "unreachable", reasons: ["cancelled"] });
  }

  const scores: RuleScore[] = [];
  const hostnameRule = detectPlatformRuleId(variant.baseUrl);
  const family = familyHint(modelId);

  for (const rule of candidates) {
    const caseResults: RuleCaseResult[] = [];
    for (const built of cases) {
      const item = prepared.find(p => p.rule === rule && p.built.id === built.id);
      if (!item) {
        continue;
      }
      if (item.skipReason) {
        const result: RuleCaseResult = {
          rule,
          case: built.id,
          status: "unsupported",
          reason: item.skipReason,
        };
        caseResults.push(result);
        emit(options, { type: "case", ...result });
        continue;
      }
      const key = dedupeKey("POST", item.routing.targetUrl, item.outboundBody);
      let response = stored.get(key);
      if (!response) {
        caseResults.push({
          rule,
          case: built.id,
          status: "inconclusive",
          reason: "missing_response",
        });
        continue;
      }

      if (response.status === 0) {
        const result: RuleCaseResult = {
          rule,
          case: built.id,
          status: "inconclusive",
          reason: response.body === "cancelled" ? "cancelled" : "timeout",
        };
        caseResults.push(result);
        emit(options, { type: "case", ...result });
        continue;
      }

      const httpJudge = httpStatusToCaseStatus(response.status);
      if (httpJudge) {
        const result: RuleCaseResult = {
          rule,
          case: built.id,
          status: httpJudge.status,
          reason: httpJudge.reason,
          httpStatus: response.status,
          upstreamError: maskSecrets(response.body, apiKey),
        };
        caseResults.push(result);
        emit(options, { type: "case", ...result });
        continue;
      }

      const toolsDropped = outboundDroppedTools(
        item.outboundBody.toString("utf-8"),
        item.inboundHadTools
      );
      const noneItem = prepared.find(entry => entry.rule === "none" && entry.built.id === built.id);
      const noneKeptEffort = noneItem
        ? !outboundDroppedEffort(noneItem.outboundBody.toString("utf-8"))
        : false;
      const effortDropped =
        built.id === "chat" &&
        noneKeptEffort &&
        outboundDroppedEffort(item.outboundBody.toString("utf-8"));

      let converted: unknown;
      try {
        converted = convertUpstreamForClient({
          rawBody: response.body,
          contentType: response.contentType,
          provider: item.provider,
          clientPath: built.clientPath,
          originalModel: modelId,
          upstreamWire: item.upstreamWire,
          originalResponsesEcho: item.originalResponsesEcho,
        });
      } catch (err) {
        const result: RuleCaseResult = {
          rule,
          case: built.id,
          status: "fail",
          reason: "convert_failed",
          httpStatus: response.status,
          upstreamError: maskSecrets(err instanceof Error ? err.message : String(err), apiKey),
        };
        caseResults.push(result);
        emit(options, { type: "case", ...result });
        continue;
      }

      let judged =
        built.id === "chat"
          ? judgeChat(converted, effortDropped)
          : built.id === "tools" || built.id === "codex_tools"
            ? judgeTools(converted, toolsDropped)
            : judgeWebSearch(converted, response.body);

      if (
        (built.id === "tools" || built.id === "codex_tools") &&
        judged.reason === "no_tool_call" &&
        upstreamCount < maxUpstream
      ) {
        try {
          response = await sendWithRetry(
            item.routing.targetUrl,
            headersForFetch(item.routing.headers),
            item.outboundBody
          );
          stored.set(`${key}:retry`, response);
          converted = convertUpstreamForClient({
            rawBody: response.body,
            contentType: response.contentType,
            provider: item.provider,
            clientPath: built.clientPath,
            originalModel: modelId,
            upstreamWire: item.upstreamWire,
            originalResponsesEcho: item.originalResponsesEcho,
          });
          judged = judgeTools(converted, toolsDropped);
        } catch {
          judged = { status: "inconclusive", reason: "no_tool_call" };
        }
      }

      const result: RuleCaseResult = {
        rule,
        case: built.id,
        status: judged.status,
        reason: judged.reason,
        httpStatus: response.status,
      };
      caseResults.push(result);
      emit(options, { type: "case", ...result });
    }

    scores.push({
      rule,
      cases: caseResults,
      hostnameMatch: options.ignoreHostname ? false : hostnameRule === rule,
      familyMatch:
        family === rule ||
        (family === "xai" && rule === "azure-openai" && modelId.toLowerCase().includes("grok")),
    });
  }

  for (const score of scores) {
    const sample = prepared.find(item => item.rule === score.rule);
    if (!sample) {
      continue;
    }
    const key = dedupeKey("POST", sample.routing.targetUrl, sample.outboundBody);
    const response = stored.get(key);
    const detected = response ? detectResponseFingerprint(response.body) : undefined;
    score.fingerprint = detected === score.rule ? detected : undefined;
  }

  const rankedPreview = recommendPlatformRule({ scores, autoRule });
  const streamCandidates = scores
    .filter(score => !score.cases.some(item => item.status === "fail"))
    .slice(0, 2);
  const streamWinner: PlatformRuleSetting | undefined =
    rankedPreview.rule === "auto" ? autoRule : rankedPreview.rule;
  const streamOrder: PlatformRuleSetting[] = streamWinner
    ? [
        streamWinner,
        ...streamCandidates.map(s => s.rule).filter(rule => rule !== streamWinner),
      ].slice(0, 2)
    : streamCandidates.map(s => s.rule);

  for (const rule of options.skipStreamCheck ? [] : streamOrder) {
    if (parent.aborted || Date.now() > deadline || upstreamCount >= maxUpstream) {
      break;
    }
    const provider = snapshotProvider(variant, apiKey, rule);
    const streamCase = buildChatCase(modelId, true);
    const routing = buildRouting(provider, apiKey, streamCase.clientPath);
    const inbound = Buffer.from(JSON.stringify(streamCase.inbound), "utf-8");
    upstreamCount += 1;
    const judged = await runStreamCheck({
      provider,
      routing,
      inboundBody: inbound,
      timeoutMs: RULE_TEST_REQUEST_TIMEOUT_MS,
      signal: parent,
    });
    const result: RuleCaseResult = {
      rule,
      case: "stream",
      status: judged.status,
      reason: judged.reason,
    };
    const score = scores.find(item => item.rule === rule);
    score?.cases.push(result);
    emit(options, { type: "case", ...result });
  }

  const recommendation = recommendPlatformRule({ scores, autoRule });
  log.info(
    `[wizard/rule-test] outcome=${recommendation.outcome} rule=${recommendation.rule ?? "-"} requests=${upstreamCount}`
  );
  return finish({
    type: "done",
    outcome: recommendation.outcome,
    rule: recommendation.rule,
    equivalentRules: recommendation.equivalentRules,
    reasons: recommendation.reasons,
  });
}
