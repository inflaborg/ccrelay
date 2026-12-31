/**
 * Layer 3: hostname → outbound tools, messages; inbound Chat → Anthropic content shaping.
 */

import { isGoogleAIPlatform } from "../../shared/googleAIPlatform";
import type { AnthropicSseEventRow } from "./glm/anthropic-sse-emitter";

import type { OpenAIMessage } from "../adapters/anthropic-to-openai-chat-request";
import type { AnthropicContentBlock } from "../adapters/openai-chat-to-anthropic-response";
import {
  matchHostedToolRuleForBaseUrl,
  platformMatchOptions,
  type PlatformMatchOptions,
} from "./matchRule";
import { type HostedToolRule } from "./rules";
import {
  MESSAGE_TRANSFORM_REGISTRY,
  REQUEST_SANITIZE_REGISTRY,
  RESPONSES_SANITIZE_REGISTRY,
  CHAT_RESPONSE_SANITIZE_REGISTRY,
  RESPONSE_TRANSFORM_REGISTRY,
  TOOL_TRANSFORM_REGISTRY,
  ANTHROPIC_SSE_TRANSFORM_REGISTRY,
  passthroughTransform,
} from "./registries";

export type { HostedToolRule, PlatformTransformRule, PlatformMessageRule } from "./rules";

export type { PlatformMatchOptions } from "./matchRule";
export { matchHostedToolRuleForBaseUrl, platformMatchOptions } from "./matchRule";

export type {
  HostedToolTransform,
  PlatformAnthropicSseTransform,
  PlatformMessageTransform,
  PlatformRequestSanitizeTransform,
  PlatformChatResponseSanitizeTransform,
  PlatformResponseTransform,
  PlatformToolTransform,
} from "./registries";

export {
  glmFlattenContentTransform,
  glmChatSanitize,
  mimoAnnotationsWebSearchResponseTransform,
  mimoWebSearchTransform,
  minimaxChatSanitize,
  minimaxReasoningDetailsResponseTransform,
  deepseekChatSanitize,
  normalizeDeepseekEffort,
  azureGrokChatSanitize,
  azureGrokResponsesSanitize,
  grokSanitizeOwnsChatRequest,
  isGrokModel,
  isXaiCompliantToolSchema,
  normalizeGrokReasoningEffort,
  normalizeGrokToolParameters,
  xaiChatSanitize,
  azureResponsesWebSearchResponseTransform,
  sanitizeAzureResponsesRequestTools,
  mapAzureResponsesToolEntryForHostedWebSearch,
  azureChatSanitize,
  canGeminiDisableThinking,
  geminiChatSanitize,
  geminiThoughtTagsResponseTransform,
  normalizeGeminiEffort,
  passthroughTransform,
  isPlainObject,
  OPENAI_CHAT_MAX_TOOLS,
  capOpenAiChatTools,
  customToFunctionShim,
  openaiChatStrictToolsSanitize,
  extractLongcatToolCalls,
  parseLongcatArgValue,
  sanitizeLongcatChatCompletion,
  TOOL_TRANSFORM_REGISTRY,
  MESSAGE_TRANSFORM_REGISTRY,
  REQUEST_SANITIZE_REGISTRY,
  RESPONSES_SANITIZE_REGISTRY,
  CHAT_RESPONSE_SANITIZE_REGISTRY,
  RESPONSE_TRANSFORM_REGISTRY,
  ANTHROPIC_SSE_TRANSFORM_REGISTRY,
  TRANSFORM_REGISTRY,
} from "./registries";

export {
  hostnameMatchesDomain,
  hostnameMatchesDomainOrSubdomain,
  normalizedHostnameFromBaseUrl,
} from "./hostname";

export { ruleHostnameMatches } from "./ruleHostname";

export {
  parseAnthropicSseRows,
  serializeAnthropicSseRows,
  type AnthropicSseEventRow,
} from "./glm/anthropic-sse-emitter";

export { anthropicMessagesBodyHasHostedWebSearch } from "./anthropic-hosted-detect";
export {
  parseGlmToolResultAsSearchEntries,
  transformGlmAnthropicSearchSseRows,
  glmWebSearchServerToolName,
} from "./glm/anthropic-sse";
export { transformLongcatAnthropicSseRows } from "./longcat/anthropic-sse";

/** Routing slice used to strip outbound query per platform rule (no server-layer import). */
export interface PlatformOutboundQueryRouting {
  targetUrl: string;
  targetQuery: string;
  targetPath: string;
  provider: {
    baseUrl: string;
    openaiCompat?: PlatformMatchOptions["openaiCompat"];
    platformRule?: string;
  };
}

/**
 * When the matched platform rule sets `stripQuery`, clear client query and rebuild target URL
 * without a query string (hostname-driven; no provider-specific code in callers).
 */
export function applyPlatformQueryPolicy(routing: PlatformOutboundQueryRouting): void {
  const rule = matchHostedToolRuleForBaseUrl(
    routing.provider.baseUrl,
    platformMatchOptions(routing.provider)
  );
  if (!rule?.stripQuery || !routing.targetQuery) {
    return;
  }
  routing.targetQuery = "";
  const b = routing.provider.baseUrl.replace(/\/$/, "");
  const p = routing.targetPath.startsWith("/") ? routing.targetPath : `/${routing.targetPath}`;
  routing.targetUrl = `${b}${p}`;
}

/** Match first rule that declares outbound `responses` transforms. */
function matchPlatformResponseRule(
  baseUrl: string,
  options: PlatformMatchOptions
): HostedToolRule | undefined {
  const rule = matchHostedToolRuleForBaseUrl(baseUrl, options);
  return rule?.responses ? rule : undefined;
}

/** Match first rule that declares `messages` transforms. */
function matchPlatformMessageRule(
  baseUrl: string,
  options: PlatformMatchOptions
): HostedToolRule | undefined {
  const rule = matchHostedToolRuleForBaseUrl(baseUrl, options);
  return rule?.messages ? rule : undefined;
}

/** Match first rule that declares inbound Anthropic SSE buffered transforms. */
export function matchAnthropicSseRule(
  baseUrl: string,
  options: PlatformMatchOptions
): HostedToolRule | undefined {
  const rule = matchHostedToolRuleForBaseUrl(baseUrl, options);
  return rule?.anthropicSse ? rule : undefined;
}

/**
 * Normalize one hosted Chat `tools[]` entry for `baseUrl`'s upstream.
 * Unknown upstreams use `passthrough` transform.
 */
export function normalizeToolForProvider(
  tool: Record<string, unknown>,
  baseUrl: string,
  options: PlatformMatchOptions
): Record<string, unknown> {
  const toolType = typeof tool.type === "string" ? tool.type : "";
  const rule = matchHostedToolRuleForBaseUrl(baseUrl, options);
  const transformName = rule?.tools?.[toolType] ?? "passthrough";
  const transform = TOOL_TRANSFORM_REGISTRY[transformName] ?? passthroughTransform;
  return transform(tool);
}

export interface NormalizeToolsResult {
  tools: Record<string, unknown>[];
  toolChoice?: unknown;
}

/**
 * Apply per-provider outbound transforms to Chat Completions `tools[]` before upstream.
 */
export function normalizeToolsForProvider(
  tools: Record<string, unknown>[],
  baseUrl: string,
  options: PlatformMatchOptions,
  toolChoice?: unknown
): NormalizeToolsResult {
  if (tools.length === 0) {
    return { tools, toolChoice };
  }

  const normalized = tools.map(t => normalizeToolForProvider(t, baseUrl, options));
  return { tools: normalized, toolChoice };
}

/** Alias for readability at call sites (`bodyProcessor`). */
export function applyPlatformToolTransforms(
  tools: Record<string, unknown>[],
  baseUrl: string,
  options: PlatformMatchOptions,
  toolChoice?: unknown
): NormalizeToolsResult {
  return normalizeToolsForProvider(tools, baseUrl, options, toolChoice);
}

/**
 * After generic Anthropic→OpenAI Chat conversion: apply hostname-specific body/path overrides.
 */
/**
 * Apply outbound Responses body sanitization when the platform rule declares `responsesSanitize`.
 */
export function applyPlatformResponsesSanitize(
  body: Record<string, unknown>,
  baseUrl: string,
  options: PlatformMatchOptions
): void {
  const rule = matchHostedToolRuleForBaseUrl(baseUrl, options);
  const key = rule?.responsesSanitize;
  if (!key) {
    return;
  }
  RESPONSES_SANITIZE_REGISTRY[key]?.(body);
}

/** Apply per-provider outbound message transforms inside Chat bodies. */
export function applyPlatformMessageTransforms(
  messages: OpenAIMessage[],
  baseUrl: string,
  options: PlatformMatchOptions
): OpenAIMessage[] {
  const rule = matchPlatformMessageRule(baseUrl, options);
  if (!rule?.messages) {
    return messages;
  }
  const transform = MESSAGE_TRANSFORM_REGISTRY[rule.messages];
  if (!transform) {
    return messages;
  }
  return transform(messages);
}

/**
 * Apply outbound Chat Completions body sanitization when the platform rule declares `requestSanitize`.
 */
export function applyPlatformRequestSanitize(
  body: Record<string, unknown>,
  baseUrl: string,
  options: PlatformMatchOptions
): void {
  const rule = matchHostedToolRuleForBaseUrl(baseUrl, options);
  const key = rule?.requestSanitize;
  if (!key) {
    return;
  }
  const fn = REQUEST_SANITIZE_REGISTRY[key];
  fn?.(body);
}

/**
 * Apply inbound OpenAI Chat Completions sanitization (e.g. LongCat XML → `tool_calls`)
 * when the platform rule declares `chatResponseSanitize`.
 */
export function applyPlatformChatResponseSanitize(
  body: Record<string, unknown>,
  baseUrl: string,
  options: PlatformMatchOptions
): void {
  const rule = matchHostedToolRuleForBaseUrl(baseUrl, options);
  const key = rule?.chatResponseSanitize;
  if (!key) {
    return;
  }
  const fn = CHAT_RESPONSE_SANITIZE_REGISTRY[key];
  fn?.(body);
}

/** True when the platform rule buffers streamed assistant text to rewrite tool XML at finish. */
export function platformBuffersChatContentForToolParse(
  baseUrl: string,
  options: PlatformMatchOptions
): boolean {
  const rule = matchHostedToolRuleForBaseUrl(baseUrl, options);
  return typeof rule?.chatResponseSanitize === "string" && rule.chatResponseSanitize.length > 0;
}

/**
 * True when the platform must see the complete Chat completion before converting it to Anthropic
 * (inbound sanitize or response transforms), so Anthropic clients cannot be streamed live.
 */
export function platformRequiresBufferedChatResponse(
  baseUrl: string,
  options: PlatformMatchOptions
): boolean {
  // Native Gemini already emits structured thought and tool parts, not Chat thought tags.
  if (isGoogleAIPlatform(baseUrl)) {
    return false;
  }
  if (platformBuffersChatContentForToolParse(baseUrl, options)) {
    return true;
  }
  const rule = matchPlatformResponseRule(baseUrl, options);
  if (rule?.responses && RESPONSE_TRANSFORM_REGISTRY[rule.responses]) {
    return true;
  }
  // Azure Chat replies were buffered while hosted search used a Responses transform.
  // Keep that Chat behavior after search conversion moved onto every Responses reply.
  const hosted = matchHostedToolRuleForBaseUrl(baseUrl, options);
  return hosted?.hostedWebSearch?.wire === "responses" && hosted.provider === "azure-openai";
}

/**
 * Inject provider-specific inbound blocks into Anthropic `content` built from upstream Chat completion JSON.
 */
export function applyPlatformResponseTransforms(
  openaiCompletionBody: Record<string, unknown>,
  anthropicContent: AnthropicContentBlock[],
  baseUrl: string,
  options: PlatformMatchOptions
): AnthropicContentBlock[] {
  const rule = matchPlatformResponseRule(baseUrl, options);
  if (!rule?.responses) {
    return anthropicContent;
  }
  const transform = RESPONSE_TRANSFORM_REGISTRY[rule.responses];
  if (!transform) {
    return anthropicContent;
  }
  return transform(openaiCompletionBody, anthropicContent);
}

/**
 * Apply Anthropic SSE row rewrite from `PLATFORM_TRANSFORM_RULES` (hostname + registry key).
 * No-op when `baseUrl` has no matching `anthropicSse` rule.
 */
export function applyAnthropicSseRowsPlatformTransform(
  rows: AnthropicSseEventRow[],
  baseUrl: string,
  options: PlatformMatchOptions
): AnthropicSseEventRow[] {
  const rule = matchAnthropicSseRule(baseUrl, options);
  if (!rule?.anthropicSse) {
    return rows;
  }
  const transform = ANTHROPIC_SSE_TRANSFORM_REGISTRY[rule.anthropicSse];
  return transform?.(rows) ?? rows;
}
