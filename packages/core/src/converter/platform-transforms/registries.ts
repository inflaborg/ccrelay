/**
 * Layer 2: named transforms — separate registries for tools, messages, responses.
 */

/* eslint-disable @typescript-eslint/naming-convention */

import type { OpenAIMessage } from "../adapters/anthropic-to-openai-chat-request";
import type { AnthropicContentBlock } from "../adapters/openai-chat-to-anthropic-response";
import type { AnthropicSseEventRow } from "./glm/anthropic-sse-emitter";
import { azureResponsesWebSearchResponseTransform } from "./azure-openai/responses-web-search";
import { azureResponsesSanitize } from "./azure-openai/responses-sanitize";
import { xaiResponsesSanitize } from "./grok/responses-sanitize";
import { transformGlmAnthropicSearchSseRows } from "./glm/anthropic-sse";
import { transformLongcatAnthropicSseRows } from "./longcat/anthropic-sse";
import { sanitizeLongcatChatCompletion } from "./longcat/chat-tool-calls";
import { glmFlattenContentTransform } from "./glm/messages";
import { mimoWebSearchTransform } from "./xiaomimimo/tools";
import { mimoAnnotationsWebSearchResponseTransform } from "./xiaomimimo/responses";
import { azureChatSanitize } from "./azure-openai/chat-sanitize";
import { glmChatSanitize } from "./glm/request-sanitize";
import { geminiChatSanitize } from "./gemini/request-sanitize";
import { geminiThoughtTagsResponseTransform } from "./gemini/response-thoughts";
import { deepseekChatSanitize } from "./deepseek/request-sanitize";
import { xaiChatSanitize } from "./grok/request-sanitize";
import { minimaxChatSanitize } from "./minimax/request-sanitize";
import { minimaxReasoningDetailsResponseTransform } from "./minimax/response-reasoning";
import { passthroughTransform } from "./passthrough";

/** Outbound Chat `tools[]` entry (`type` keyed by rule). */
export type PlatformToolTransform = (tool: Record<string, unknown>) => Record<string, unknown>;

/** Legacy alias (same function shape as hosted outbound tools). */
export type HostedToolTransform = PlatformToolTransform;

export type PlatformMessageTransform = (messages: OpenAIMessage[]) => OpenAIMessage[];

/** Inbound Chat completion blob + Anthropic `content` slice (post protocol conversion). */
export type PlatformResponseTransform = (
  openaiCompletionBody: Record<string, unknown>,
  anthropicContent: AnthropicContentBlock[]
) => AnthropicContentBlock[];

/** Buffered rewrite of upstream Anthropic `text/event-stream` rows (`data:` payloads). */
export type PlatformAnthropicSseTransform = (
  rows: AnthropicSseEventRow[]
) => AnthropicSseEventRow[];

/** Outbound Chat Completions JSON body sanitize (provider-specific). */
export type PlatformRequestSanitizeTransform = (body: Record<string, unknown>) => void;

/** Inbound OpenAI Chat Completions JSON sanitize (before cross-protocol conversion). */
export type PlatformChatResponseSanitizeTransform = (body: Record<string, unknown>) => void;

/** Outbound Responses JSON body sanitize (provider-specific). */
export const RESPONSES_SANITIZE_REGISTRY: Readonly<
  Record<string, PlatformRequestSanitizeTransform>
> = {
  "azure-responses-sanitize": azureResponsesSanitize,
  "xai-responses-sanitize": xaiResponsesSanitize,
};
export const TOOL_TRANSFORM_REGISTRY: Readonly<Record<string, PlatformToolTransform>> = {
  "mimo-web-search": mimoWebSearchTransform,
  passthrough: passthroughTransform,
};

export const MESSAGE_TRANSFORM_REGISTRY: Readonly<Record<string, PlatformMessageTransform>> = {
  "glm-flatten-content": glmFlattenContentTransform,
};

export const RESPONSE_TRANSFORM_REGISTRY: Readonly<Record<string, PlatformResponseTransform>> = {
  "mimo-annotations-web-search": mimoAnnotationsWebSearchResponseTransform,
  "minimax-reasoning-details": minimaxReasoningDetailsResponseTransform,
  "hosted-responses-web-search": azureResponsesWebSearchResponseTransform,
  "gemini-thought-tags": geminiThoughtTagsResponseTransform,
};

export const ANTHROPIC_SSE_TRANSFORM_REGISTRY: Readonly<
  Record<string, PlatformAnthropicSseTransform>
> = {
  "glm-web-search-prime-normalize": transformGlmAnthropicSearchSseRows,
  "longcat-message-start-usage": transformLongcatAnthropicSseRows,
};

export const REQUEST_SANITIZE_REGISTRY: Readonly<Record<string, PlatformRequestSanitizeTransform>> =
  {
    "azure-chat-sanitize": azureChatSanitize,
    "deepseek-chat-sanitize": deepseekChatSanitize,
    "gemini-chat-sanitize": geminiChatSanitize,
    "glm-chat-sanitize": glmChatSanitize,
    "minimax-chat-sanitize": minimaxChatSanitize,
    "xai-chat-sanitize": xaiChatSanitize,
  };

export const CHAT_RESPONSE_SANITIZE_REGISTRY: Readonly<
  Record<string, PlatformChatResponseSanitizeTransform>
> = {
  "longcat-xml-tool-calls": sanitizeLongcatChatCompletion,
};

export { passthroughTransform, isPlainObject } from "./passthrough";
export { glmFlattenContentTransform } from "./glm/messages";
export { mimoAnnotationsWebSearchResponseTransform } from "./xiaomimimo/responses";
export { mimoWebSearchTransform } from "./xiaomimimo/tools";
export { azureResponsesWebSearchResponseTransform } from "./azure-openai/responses-web-search";
export {
  mapAzureResponsesToolEntryForHostedWebSearch,
  sanitizeAzureResponsesRequestTools,
} from "./azure-openai/responses-request-tools";
export { azureChatSanitize } from "./azure-openai/chat-sanitize";
export { deepseekChatSanitize, normalizeDeepseekEffort } from "./deepseek/request-sanitize";
export {
  azureGrokChatSanitize,
  azureGrokResponsesSanitize,
  grokSanitizeOwnsChatRequest,
  isGrokModel,
  normalizeGrokReasoningEffort,
  xaiChatSanitize,
} from "./grok/request-sanitize";
export {
  isXaiCompliantToolSchema,
  normalizeGrokToolParameters,
  type GrokSchemaStrategy,
} from "./grok/tool-schema";
export { glmChatSanitize } from "./glm/request-sanitize";
export {
  canGeminiDisableThinking,
  geminiChatSanitize,
  normalizeGeminiEffort,
} from "./gemini/request-sanitize";
export { geminiThoughtTagsResponseTransform } from "./gemini/response-thoughts";
export { minimaxChatSanitize } from "./minimax/request-sanitize";
export { minimaxReasoningDetailsResponseTransform } from "./minimax/response-reasoning";
export {
  OPENAI_CHAT_MAX_TOOLS,
  capOpenAiChatTools,
  customToFunctionShim,
  openaiChatStrictToolsSanitize,
} from "./openai-chat-strict-tools";
export {
  extractLongcatToolCalls,
  parseLongcatArgValue,
  sanitizeLongcatChatCompletion,
} from "./longcat/chat-tool-calls";

/** @deprecated Prefer `TOOL_TRANSFORM_REGISTRY`. */
export const TRANSFORM_REGISTRY = TOOL_TRANSFORM_REGISTRY;
