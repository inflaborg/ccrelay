/**
 * Body Processor Stage - handles request body transformation
 */

import type { RoutingContext, BodyProcessResult } from "./context";
import { isGoogleAIPlatform } from "../../shared/googleAIPlatform";
import { toGoogleRequest } from "../../converter/adapters/google-ai-platform/request";
import { applyModelToolPolicy } from "./modelToolPolicy";
import { applyModelMapping } from "./modelMapping";
import {
  convertRequestToOpenAI,
  convertOpenAIRequestToAnthropic,
  convertResponsesRequestToChatCompletions,
  convertOpenAIMessageRequestToResponsesRequest,
  extractResponsesEcho,
  isOpenAIChatCompletionsRequest,
  isOpenAIResponsesRequest,
  mapAnthropicWirePathToOpenAiUpstream,
  mapOpenAiWirePathToAnthropicUpstream,
  stripBillingHeaderFromAnthropicBody,
  sanitizeAnthropicOutboundBody,
  rewriteEmbeddedModelAliasInAnthropicBody,
  type ResponsesRequestEcho,
} from "../../converter";
import type { OpenAIMessageRequest } from "../../converter/adapters/anthropic-to-openai-chat-request";
import { looksLikeAliasWireId } from "../../shared/aliasHash";
import { coalesceLeadingSystemMessages } from "../../converter/chat-system-coalesce";
import type { OpenAIMessage } from "../../converter/adapters/anthropic-to-openai-chat-request";
import {
  normalizeOpenAiChatMaxOutputFields,
  ensureOpenAiChatStreamUsageIncluded,
} from "../../converter/rules/openai-chat-model-rules";
import { sanitizeOpenAiChatToolArgumentsInMessages } from "../../converter/rules/openai-tool-call-arguments";
import { sanitizeOpenAiChatRequestRecord } from "../../converter/model-meta/sanitize-openai-chat";
import {
  normalizeToolsForProvider,
  applyPlatformMessageTransforms,
  applyPlatformQueryPolicy,
  applyPlatformRequestSanitize,
  applyPlatformResponsesSanitize,
  matchAnthropicSseRule,
  matchHostedToolRuleForBaseUrl,
  openaiChatStrictToolsSanitize,
  capOpenAiChatTools,
  grokSanitizeOwnsChatRequest,
  platformMatchOptions,
  platformRequiresBufferedChatResponse,
} from "../../converter/platform-transforms";
import type { PlatformMatchOptions } from "../../converter/platform-transforms";
import { sanitizeResponsesWebSearchTools } from "../../converter/platform-transforms/responses-web-search-tools";
import { anthropicBodyHasHostedTool } from "../../converter/hosted-tools";
import { ScopedLogger } from "../../utils/logger";
import type { ApiSurface } from "../../types";
import {
  chatBodyRequestsWebSearch,
  clientWireOf,
  resolveUpstreamWire,
  responsesBodyRequestsWebSearch,
  type UpstreamWire,
} from "./upstreamWire";

const log = new ScopedLogger("BodyProcessor");

/** OpenAI Chat outbound: path after routing targets `/chat/completions`. */
function isOpenAiChatCompletionsTargetPath(targetPath: string): boolean {
  return targetPath.toLowerCase().includes("chat/completions");
}

function isAnthropicMessagesTargetPath(targetPath: string, method: string): boolean {
  return method === "POST" && targetPath === "/v1/messages";
}

function applyAnthropicOutboundSanitizeIfNeeded(
  body: Buffer,
  routing: RoutingContext,
  upstreamWire: ApiSurface
): Buffer {
  if (upstreamWire !== "anthropic") {
    return body;
  }
  if (!isAnthropicMessagesTargetPath(routing.targetPath, routing.method) || !body.length) {
    return body;
  }
  return sanitizeAnthropicOutboundBody(body);
}

function applyHostedToolsToOpenAiChatRecord(
  data: Record<string, unknown>,
  baseUrl: string,
  matchOpts: PlatformMatchOptions
): void {
  const tools = data.tools;
  if (!Array.isArray(tools) || tools.length === 0) {
    return;
  }
  const { tools: outTools, toolChoice } = normalizeToolsForProvider(
    tools as Record<string, unknown>[],
    baseUrl,
    matchOpts,
    data.tool_choice
  );
  data.tools = outTools;
  if (toolChoice !== undefined) {
    data.tool_choice = toolChoice;
  }
}

function applyPlatformMessagesToOpenAiChatRecord(
  data: Record<string, unknown>,
  baseUrl: string,
  matchOpts: PlatformMatchOptions
): void {
  const messages = data.messages;
  if (!Array.isArray(messages) || messages.length === 0) {
    return;
  }
  data.messages = applyPlatformMessageTransforms(messages as OpenAIMessage[], baseUrl, matchOpts);
}

function applyPlatformTransformsToOpenAiChatBody(
  body: Buffer,
  baseUrl: string,
  clientModelHint: string | undefined,
  matchOpts: PlatformMatchOptions,
  singleLeadingSystem?: boolean
): Buffer {
  if (!body.length) {
    return body;
  }
  try {
    const data = JSON.parse(body.toString("utf-8")) as Record<string, unknown>;
    if (!isOpenAIChatCompletionsRequest(data)) {
      return body;
    }
    if (singleLeadingSystem === true && Array.isArray(data.messages)) {
      data.messages = coalesceLeadingSystemMessages(data.messages as OpenAIMessage[]);
    }
    normalizeOpenAiChatMaxOutputFields(data, clientModelHint);
    ensureOpenAiChatStreamUsageIncluded(data);
    applyHostedToolsToOpenAiChatRecord(data, baseUrl, matchOpts);
    openaiChatStrictToolsSanitize(data, baseUrl, matchOpts);
    // OpenAI Chat Completions hard limit — after strictTools so truncation sees the filtered list.
    capOpenAiChatTools(data);
    applyPlatformMessagesToOpenAiChatRecord(data, baseUrl, matchOpts);
    applyPlatformRequestSanitize(data, baseUrl, matchOpts);
    sanitizeOpenAiChatToolArgumentsInMessages(data.messages);
    // Grok cleanup already mapped reasoning_effort. The generic sanitizer treats
    // Grok as openai-default and would delete it.
    if (!grokSanitizeOwnsChatRequest(baseUrl, data.model, matchOpts)) {
      sanitizeOpenAiChatRequestRecord(data);
    }
    return Buffer.from(JSON.stringify(data), "utf-8");
  } catch {
    return body;
  }
}

function extractClientWireModel(rawBody: Buffer): string | undefined {
  if (!rawBody || rawBody.length === 0) {
    return undefined;
  }
  try {
    const d = JSON.parse(rawBody.toString("utf-8")) as Record<string, unknown>;
    return typeof d.model === "string" ? d.model : undefined;
  } catch {
    return undefined;
  }
}

function parseJsonRecord(body: Buffer): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(body.toString("utf-8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function matchOptsEarly(provider: RoutingContext["provider"]): PlatformMatchOptions {
  return platformMatchOptions(provider);
}

function buildTargetUrl(baseUrl: string, path: string, query: string): string {
  const b = baseUrl.replace(/\/$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${b}${p}${query}`;
}

/** `ApiSurface` used by response handling for an upstream wire. */
export function apiSurfaceOfWire(wire: UpstreamWire): ApiSurface {
  if (wire === "anthropic") {
    return "anthropic";
  }
  return wire === "responses" ? "openai_responses" : "openai";
}

function applyCrossProtocolUpstreamPath(
  routing: RoutingContext,
  clientSurface: ApiSurface,
  upstreamWire: ApiSurface,
  needsConversion: boolean
): void {
  if (!needsConversion) {
    return;
  }
  let next = routing.targetPath;
  if (clientSurface === "anthropic" && upstreamWire === "openai") {
    next = mapAnthropicWirePathToOpenAiUpstream(routing.targetPath, routing.method);
  } else if (clientSurface === "openai" && upstreamWire === "anthropic") {
    next = mapOpenAiWirePathToAnthropicUpstream(routing.targetPath, routing.method);
  }
  if (next !== routing.targetPath) {
    routing.targetPath = next;
    routing.targetUrl = buildTargetUrl(routing.provider.baseUrl, next, routing.targetQuery);
    log.info(
      `[CrossProtocolPath] ${routing.path} (${String(clientSurface)}->${String(upstreamWire)}) upstream path=${next} target="${routing.targetUrl}"`
    );
  }
}

/**
 * Cross-protocol: streaming is not supported in the first version — force non-streaming upstream.
 */
function forceDisableStreamInBody(body: Buffer, label: string): Buffer {
  if (!body || body.length === 0) {
    return body;
  }
  try {
    const data = JSON.parse(body.toString("utf-8")) as Record<string, unknown>;
    if (data.stream === true || data.stream === "true") {
      data.stream = false;
      delete data.stream_options;
      log.info(
        `[${label}] stream=true is not supported for cross-protocol conversion; forcing stream=false`
      );
      return Buffer.from(JSON.stringify(data), "utf-8");
    }
  } catch {
    // ignore
  }
  return body;
}

/**
 * BodyProcessor maps models and converts the request into the upstream protocol chosen by
 * `resolveUpstreamWire`.
 */
export class BodyProcessor {
  /**
   * Process request body
   */
  process(rawBody: Buffer, routing: RoutingContext, databaseEnabled: boolean): BodyProcessResult {
    let originalRequestBody: string | undefined;
    let requestBodyLog: string | undefined;

    if (databaseEnabled && rawBody.length > 0) {
      try {
        originalRequestBody = rawBody.toString("utf-8");
      } catch {
        originalRequestBody = undefined;
      }
    }

    const clientSurface: ApiSurface = routing.clientSurface;
    const pt = routing.provider.providerType;
    const clientWire = clientWireOf(clientSurface);
    const defaultWire = resolveUpstreamWire({ provider: routing.provider, clientSurface }).wire;
    const upstreamWire: ApiSurface = pt === "anthropic" ? "anthropic" : "openai";
    const needsConversion = clientWire !== defaultWire;

    applyPlatformQueryPolicy(routing);
    applyCrossProtocolUpstreamPath(routing, clientSurface, upstreamWire, needsConversion);

    // GET or no body: no JSON conversion; upstream path already aligned when needsConversion
    if (routing.method === "GET" || !rawBody || rawBody.length === 0) {
      const body = rawBody && rawBody.length > 0 ? rawBody : Buffer.alloc(0);
      if (databaseEnabled && body.length > 0) {
        try {
          requestBodyLog = body.toString("utf-8");
        } catch {
          requestBodyLog = undefined;
        }
      }
      return {
        body,
        originalModel: undefined,
        originalRequestBody,
        requestBodyLog,
        upstreamWire: defaultWire,
      };
    }

    const clientWireModel = extractClientWireModel(rawBody);
    let body = applyModelMapping(rawBody, routing.provider);

    if (clientSurface === "anthropic" && clientWireModel) {
      const mappedModel = extractClientWireModel(body);
      if (mappedModel && mappedModel !== clientWireModel && looksLikeAliasWireId(clientWireModel)) {
        body = rewriteEmbeddedModelAliasInAnthropicBody(body, clientWireModel, mappedModel);
      }
      body = stripBillingHeaderFromAnthropicBody(body);
    }

    let responsesStreamRequested = false;
    let streamRequested = false;
    let originalResponsesEcho: ResponsesRequestEcho | undefined;
    const clientStream = parseJsonRecord(body)?.stream === true;

    // OpenAI-family upstream whose protocol may differ from the default (rules, model preference).
    if (pt !== "anthropic" && routing.method === "POST" && body.length > 0) {
      const rerouted = this.processOpenAiFamilyRequest({
        body,
        routing,
        clientSurface,
        clientWireModel,
        clientStream,
      });
      if (rerouted) {
        body = rerouted.body;
        responsesStreamRequested = rerouted.responsesStreamRequested;
        streamRequested = rerouted.streamRequested;
        originalResponsesEcho = rerouted.originalResponsesEcho;
        return this.finish({
          body,
          routing,
          databaseEnabled,
          originalRequestBody,
          clientWireModel,
          upstreamWire: apiSurfaceOfWire(rerouted.wire),
          responsesStreamRequested,
          streamRequested,
          originalResponsesEcho,
          upstreamProtocol: rerouted.wire,
          hostedWebSearch: rerouted.hostedWebSearch,
        });
      }
    }

    if (needsConversion && clientStream) {
      if (clientSurface === "openai_responses") {
        responsesStreamRequested = true;
      } else if (clientSurface === "openai" || clientSurface === "anthropic") {
        streamRequested = true;
      }
    }

    // Anthropic→Chat streaming stays live unless the request ends up on Responses or on a
    // platform that must buffer the full completion; decided once the target is final.
    const anthropicToChatStream =
      needsConversion &&
      streamRequested &&
      clientSurface === "anthropic" &&
      upstreamWire === "openai";
    let anthropicToChatStreamSettled = !anthropicToChatStream;
    const settleAnthropicToChatStream = () => {
      if (anthropicToChatStreamSettled) {
        return;
      }
      anthropicToChatStreamSettled = true;
      const keepStream =
        isOpenAiChatCompletionsTargetPath(routing.targetPath) &&
        !platformRequiresBufferedChatResponse(
          routing.provider.baseUrl,
          platformMatchOptions(routing.provider)
        );
      if (!keepStream) {
        body = forceDisableStreamInBody(body, `${clientSurface}->${upstreamWire}`);
      }
    };

    if (needsConversion) {
      // Responses→Chat and OpenAI-surfaces→Anthropic streaming: keep stream=true upstream.
      const skipDisableStream =
        anthropicToChatStream ||
        (clientSurface === "openai_responses" && upstreamWire === "openai") ||
        ((clientSurface === "openai" || clientSurface === "openai_responses") &&
          upstreamWire === "anthropic");
      if (!skipDisableStream) {
        body = forceDisableStreamInBody(body, `${clientSurface}->${upstreamWire}`);
      }
    }

    if (needsConversion && clientSurface === "openai_responses" && upstreamWire === "openai") {
      const result = this.convertResponsesToChatCompletionsOnly(body, routing);
      if (result) {
        body = result.body;
        originalResponsesEcho = result.originalResponsesEcho;
        routing.targetPath = result.newPath;
        routing.targetUrl = buildTargetUrl(
          routing.provider.baseUrl,
          result.newPath,
          routing.targetQuery
        );
        log.info(
          `[Router] Resp->Chat: path ${routing.path} -> ${result.newPath}, target="${routing.targetUrl}"`
        );
      }
    } else if (
      needsConversion &&
      clientSurface === "openai_responses" &&
      upstreamWire === "anthropic"
    ) {
      const result = this.convertResponsesToAnthropicChain(body, routing);
      if (result) {
        body = result.body;
        originalResponsesEcho = result.originalResponsesEcho;
        routing.targetPath = result.newPath;
        routing.targetUrl = buildTargetUrl(
          routing.provider.baseUrl,
          result.newPath,
          routing.targetQuery
        );
        log.info(
          `[Router] Resp->Chat->A: path ${routing.path} -> ${result.newPath}, target="${routing.targetUrl}"`
        );
      }
    } else if (needsConversion && clientSurface === "anthropic" && upstreamWire === "openai") {
      const result = this.convertAnthropicToOpenAIRequest(body, routing);
      if (result) {
        body = result.body;
        routing.targetPath = result.newPath;
        routing.targetUrl = buildTargetUrl(
          routing.provider.baseUrl,
          result.newPath,
          routing.targetQuery
        );
        log.info(
          `[Router] A->O request: path ${routing.path} -> ${result.newPath}, target="${routing.targetUrl}"`
        );
      }
    } else if (needsConversion && clientSurface === "openai" && upstreamWire === "anthropic") {
      const result = this.convertOpenAIToAnthropicRequest(body, routing);
      if (result) {
        body = result.body;
        routing.targetPath = result.newPath;
        routing.targetUrl = buildTargetUrl(
          routing.provider.baseUrl,
          result.newPath,
          routing.targetQuery
        );
        log.info(
          `[Router] O->A request: path ${routing.path} -> ${result.newPath}, target="${routing.targetUrl}"`
        );
      }
    }

    if (isOpenAiChatCompletionsTargetPath(routing.targetPath)) {
      // Before Chat transforms: they add stream_options only when stream is still true.
      settleAnthropicToChatStream();
      if (isOpenAiChatCompletionsTargetPath(routing.targetPath)) {
        body = applyPlatformTransformsToOpenAiChatBody(
          body,
          routing.provider.baseUrl,
          clientWireModel,
          platformMatchOptions(routing.provider),
          routing.provider.singleLeadingSystem === true
        );
      }
    }
    settleAnthropicToChatStream();

    return this.finish({
      body,
      routing,
      databaseEnabled,
      originalRequestBody,
      clientWireModel,
      upstreamWire,
      responsesStreamRequested,
      streamRequested,
      originalResponsesEcho,
      upstreamProtocol: defaultWire,
      hostedWebSearch: false,
    });
  }

  /**
   * OpenAI-family upstreams (`openai`, `openai_chat`, `openai_responses`) for requests whose wire
   * is not the plain default path handled below. Returns null to fall back to the legacy path,
   * which stays byte-for-byte unchanged for Chat-bound requests.
   */
  private processOpenAiFamilyRequest(input: {
    body: Buffer;
    routing: RoutingContext;
    clientSurface: ApiSurface;
    clientWireModel: string | undefined;
    clientStream: boolean;
  }): {
    body: Buffer;
    wire: UpstreamWire;
    responsesStreamRequested: boolean;
    streamRequested: boolean;
    originalResponsesEcho?: ResponsesRequestEcho;
    hostedWebSearch: boolean;
  } | null {
    const { routing, clientSurface, clientWireModel, clientStream } = input;
    const provider = routing.provider;
    const pt = provider.providerType;
    const clientWire = clientWireOf(clientSurface);
    const parsed = parseJsonRecord(input.body);
    if (!parsed) {
      return null;
    }

    // Chat-bound request on a Chat-capable provider: keep the existing path.
    const defaultWire = resolveUpstreamWire({ provider, clientSurface }).wire;
    const legacyChatPath =
      pt !== "openai_responses" && defaultWire === "chat" && clientWire !== "responses";

    let chatView: Record<string, unknown> | undefined;
    let anthropicBody: Record<string, unknown> | undefined;
    if (clientSurface === "anthropic") {
      anthropicBody = parsed;
      const converted = this.convertAnthropicToOpenAIRequest(input.body, routing);
      chatView = converted ? parseJsonRecord(converted.body) : undefined;
      if (!chatView) {
        return null;
      }
    } else if (clientSurface === "openai") {
      chatView = parsed;
    }

    const decision = resolveUpstreamWire({
      provider,
      clientSurface,
      chatView,
      anthropicBody,
      responsesBody: clientSurface === "openai_responses" ? parsed : undefined,
    });

    if (decision.wire === "chat" && legacyChatPath && decision.reason === undefined) {
      const chatOnlySearch =
        pt === "openai_chat" &&
        (clientSurface === "openai_responses"
          ? responsesBodyRequestsWebSearch(parsed)
          : chatView
            ? chatBodyRequestsWebSearch(chatView)
            : false);
      if (chatOnlySearch) {
        log.info(
          `[Router] ${provider.id}: hosted web search is unavailable on Chat; switch to Full or Responses only`
        );
      }
      return null;
    }
    // Plain Responses passthrough on a provider without a Responses sanitize rule stays untouched.
    if (
      decision.wire === "responses" &&
      clientSurface === "openai_responses" &&
      decision.reason === undefined &&
      !matchHostedToolRuleForBaseUrl(provider.baseUrl, matchOptsEarly(provider))?.responsesSanitize
    ) {
      return null;
    }
    if (decision.wire !== "chat" && decision.wire !== "responses") {
      return null;
    }

    const matchOpts = platformMatchOptions(provider);
    if (clientSurface === "openai" && chatView && decision.wire === "responses") {
      chatView = { ...chatView };
      normalizeOpenAiChatMaxOutputFields(chatView, clientWireModel);
    }
    const hostedWebSearch =
      clientSurface === "openai_responses"
        ? responsesBodyRequestsWebSearch(parsed)
        : chatView
          ? chatBodyRequestsWebSearch(chatView)
          : false;

    if (decision.reason === "responses_tools_unsupported") {
      log.info(
        `[Router] ${provider.id}: upstream Responses rejects tools in this request; sending it as Chat` +
          (hostedWebSearch ? " (hosted web search is unavailable on Chat)" : "")
      );
    } else if (decision.reason) {
      log.info(`[Router] ${provider.id}: sending request to Responses (${decision.reason})`);
    } else if (provider.providerType === "openai_chat" && hostedWebSearch) {
      log.info(
        `[Router] ${provider.id}: hosted web search is unavailable on Chat; switch to Full or Responses only`
      );
    }

    let responsesStreamRequested = false;
    let streamRequested = false;
    let originalResponsesEcho: ResponsesRequestEcho | undefined;
    if (clientStream && clientWire !== decision.wire) {
      if (clientSurface === "openai_responses") {
        responsesStreamRequested = true;
      } else {
        streamRequested = true;
      }
    }

    let body: Buffer;
    let path: string;

    if (decision.wire === "chat") {
      if (clientSurface === "openai_responses") {
        const result = this.convertResponsesToChatCompletionsOnly(input.body, routing);
        if (!result) {
          return null;
        }
        body = result.body;
        path = result.newPath;
        originalResponsesEcho = result.originalResponsesEcho;
      } else if (clientSurface === "anthropic") {
        const converted = this.convertAnthropicToOpenAIRequest(input.body, routing);
        if (!converted) {
          return null;
        }
        body = converted.body;
        path = converted.newPath;
      } else {
        body = input.body;
        path = "/chat/completions";
      }
      const keepStream =
        clientStream &&
        (clientSurface === "openai_responses" ||
          (clientSurface === "anthropic" &&
            !platformRequiresBufferedChatResponse(provider.baseUrl, matchOpts)));
      if (clientStream && !keepStream) {
        body = forceDisableStreamInBody(body, `${clientSurface}->chat`);
      }
      routing.targetPath = path;
      body = applyPlatformTransformsToOpenAiChatBody(
        body,
        provider.baseUrl,
        clientWireModel,
        matchOpts,
        provider.singleLeadingSystem === true
      );
    } else {
      // Responses wire.
      let responsesBody: Record<string, unknown>;
      const convertedFromChat = clientSurface !== "openai_responses";
      if (!convertedFromChat) {
        responsesBody = { ...parsed };
        originalResponsesEcho = extractResponsesEcho(parsed);
      } else {
        let chat = chatView as Record<string, unknown>;
        if (clientSurface === "anthropic") {
          // Same Chat normalization the Chat path applies before platform transforms.
          chat = { ...chat };
          normalizeOpenAiChatMaxOutputFields(chat, clientWireModel);
          capOpenAiChatTools(chat);
        }
        // Live streaming only for Responses-only upstreams without hosted search.
        const liveStream = pt === "openai_responses" && clientStream && !hostedWebSearch;
        const converted = convertOpenAIMessageRequestToResponsesRequest(
          chat as unknown as OpenAIMessageRequest,
          { stream: liveStream }
        );
        responsesBody = converted.request;
        sanitizeResponsesWebSearchTools(responsesBody);
      }
      applyPlatformResponsesSanitize(responsesBody, provider.baseUrl, matchOpts);
      body = Buffer.from(JSON.stringify(responsesBody), "utf-8");
      path = "/responses";
      if (convertedFromChat && clientStream && responsesBody.stream !== true) {
        // Buffered: the executor synthesizes the client stream from the full reply.
        streamRequested = true;
      }
    }

    routing.targetPath = path;
    routing.targetUrl = buildTargetUrl(provider.baseUrl, path, routing.targetQuery);
    log.info(
      `[Router] ${clientSurface}->${decision.wire}: path ${routing.path} -> ${path}, target="${routing.targetUrl}"`
    );

    return {
      body,
      wire: decision.wire,
      responsesStreamRequested,
      streamRequested,
      originalResponsesEcho,
      hostedWebSearch: hostedWebSearch && decision.wire === "responses",
    };
  }

  private finish(input: {
    body: Buffer;
    routing: RoutingContext;
    databaseEnabled: boolean;
    originalRequestBody: string | undefined;
    clientWireModel: string | undefined;
    upstreamWire: ApiSurface;
    responsesStreamRequested: boolean;
    streamRequested: boolean;
    originalResponsesEcho: ResponsesRequestEcho | undefined;
    upstreamProtocol: UpstreamWire;
    hostedWebSearch: boolean;
  }): BodyProcessResult {
    const { routing, databaseEnabled } = input;
    let body = input.body;
    let requestBodyLog: string | undefined;

    let hasHostedWebSearchFlag = input.hostedWebSearch;
    if (
      input.upstreamProtocol === "anthropic" &&
      routing.clientSurface === "anthropic" &&
      routing.method === "POST" &&
      routing.targetPath === "/v1/messages" &&
      body.length > 0 &&
      matchAnthropicSseRule(routing.provider.baseUrl, platformMatchOptions(routing.provider))
        ?.anthropicSse
    ) {
      try {
        const d = JSON.parse(body.toString("utf-8")) as Record<string, unknown>;
        hasHostedWebSearchFlag = anthropicBodyHasHostedTool(d, "web_search");
      } catch {
        hasHostedWebSearchFlag = false;
      }
    }

    body = applyAnthropicOutboundSanitizeIfNeeded(body, routing, input.upstreamWire);
    const policy = applyModelToolPolicy(body, routing, input.upstreamProtocol);
    body = policy.body;
    // Keep the logical Chat wire for the client adapters. Google Cloud API keys
    // use the native publisher endpoint, not the project-scoped OpenAI gateway.
    if (
      isGoogleAIPlatform(routing.provider.baseUrl) &&
      routing.method === "POST" &&
      !policy.toolError
    ) {
      if (input.upstreamProtocol !== "chat" || routing.targetPath !== "/chat/completions") {
        policy.toolError = "Google AI Platform requires the Gemini Chat adapter";
      } else {
        try {
          const native = toGoogleRequest(routing.provider.id, body);
          routing.targetPath = native.path;
          routing.targetQuery = native.query;
          routing.targetUrl = buildTargetUrl(
            routing.provider.baseUrl,
            routing.targetPath,
            routing.targetQuery
          );
          body = native.body;
        } catch {
          policy.toolError =
            "Invalid Google AI Platform request. Check the Gemini model ID, messages and tool arguments.";
        }
      }
    }

    if (databaseEnabled && body && body.length > 0) {
      try {
        requestBodyLog = body.toString("utf-8");
      } catch {
        requestBodyLog = undefined;
      }
    }

    return {
      body,
      ...(policy.toolError ? { toolError: policy.toolError } : {}),
      originalModel: input.clientWireModel,
      originalRequestBody: input.originalRequestBody,
      requestBodyLog,
      upstreamWire: input.upstreamProtocol,
      ...(input.responsesStreamRequested ? { responsesStreamRequested: true } : {}),
      ...(input.streamRequested ? { streamRequested: true } : {}),
      ...(input.originalResponsesEcho !== undefined
        ? { originalResponsesEcho: input.originalResponsesEcho }
        : {}),
      ...(hasHostedWebSearchFlag ? { hasHostedWebSearch: true } : {}),
      ...(input.upstreamProtocol === "responses" && routing.clientSurface !== "openai_responses"
        ? { upstreamResponseFormat: "responses" }
        : {}),
    };
  }

  private convertAnthropicToOpenAIRequest(
    body: Buffer,
    routing: RoutingContext
  ): { body: Buffer; newPath: string } | null {
    try {
      const bodyStr = body.toString("utf-8");
      const anthropicRequest = JSON.parse(bodyStr) as Record<string, unknown>;
      if (!anthropicRequest.messages || !Array.isArray(anthropicRequest.messages)) {
        return null;
      }
      const conversionResult = convertRequestToOpenAI(
        anthropicRequest as unknown as Parameters<typeof convertRequestToOpenAI>[0],
        routing.targetPath,
        {
          providerBaseUrl: routing.provider.baseUrl,
          platformMatch: platformMatchOptions(routing.provider),
        }
      );
      return {
        body: Buffer.from(JSON.stringify(conversionResult.request), "utf-8"),
        newPath: conversionResult.newPath,
      };
    } catch (err) {
      log.error("[A->O Conversion] Failed to convert request", err);
      return null;
    }
  }

  private convertResponsesToChatCompletionsOnly(
    body: Buffer,
    routing: RoutingContext
  ): {
    body: Buffer;
    newPath: string;
    originalResponsesEcho: ResponsesRequestEcho;
  } | null {
    try {
      const bodyStr = body.toString("utf-8");
      const raw = JSON.parse(bodyStr) as Record<string, unknown>;
      if (!isOpenAIResponsesRequest(raw)) {
        return null;
      }
      const originalResponsesEcho = extractResponsesEcho(raw);
      const c = convertResponsesRequestToChatCompletions(raw, routing.targetPath, {
        providerBaseUrl: routing.provider.baseUrl,
        platformMatch: platformMatchOptions(routing.provider),
      });
      return {
        body: Buffer.from(JSON.stringify(c.request), "utf-8"),
        newPath: c.newPath,
        originalResponsesEcho,
      };
    } catch (err) {
      log.error("[Resp->Chat] Failed to convert request", err);
      return null;
    }
  }

  private convertResponsesToAnthropicChain(
    body: Buffer,
    routing: RoutingContext
  ): {
    body: Buffer;
    newPath: string;
    originalResponsesEcho: ResponsesRequestEcho;
  } | null {
    try {
      const bodyStr = body.toString("utf-8");
      const raw = JSON.parse(bodyStr) as Record<string, unknown>;
      if (!isOpenAIResponsesRequest(raw)) {
        return null;
      }
      const originalResponsesEcho = extractResponsesEcho(raw);
      const chat = convertResponsesRequestToChatCompletions(raw, routing.path, {
        providerBaseUrl: routing.provider.baseUrl,
        platformMatch: platformMatchOptions(routing.provider),
      });
      const chatReq = chat.request as unknown as Record<string, unknown>;
      applyHostedToolsToOpenAiChatRecord(
        chatReq,
        routing.provider.baseUrl,
        platformMatchOptions(routing.provider)
      );
      const c = convertOpenAIRequestToAnthropic(
        chatReq as unknown as Parameters<typeof convertOpenAIRequestToAnthropic>[0],
        chat.newPath
      );
      return {
        body: Buffer.from(JSON.stringify(c.request), "utf-8"),
        newPath: c.newPath,
        originalResponsesEcho,
      };
    } catch (err) {
      log.error("[Resp->Chat->A] Failed to convert request", err);
      return null;
    }
  }

  private convertOpenAIToAnthropicRequest(
    body: Buffer,
    routing: RoutingContext
  ): { body: Buffer; newPath: string } | null {
    try {
      const bodyStr = body.toString("utf-8");
      const oai = JSON.parse(bodyStr) as Record<string, unknown>;
      if (!isOpenAIChatCompletionsRequest(oai)) {
        return null;
      }
      applyHostedToolsToOpenAiChatRecord(
        oai,
        routing.provider.baseUrl,
        platformMatchOptions(routing.provider)
      );
      const c = convertOpenAIRequestToAnthropic(
        oai as unknown as Parameters<typeof convertOpenAIRequestToAnthropic>[0],
        routing.targetPath
      );
      return {
        body: Buffer.from(JSON.stringify(c.request), "utf-8"),
        newPath: c.newPath,
      };
    } catch (err) {
      log.error("[O->A Conversion] Failed to convert request", err);
      return null;
    }
  }
}
