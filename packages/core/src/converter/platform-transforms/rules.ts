/**
 * Layer 1: declarative hostname → platform transforms (tools, messages, responses).
 * Provider implementations live under `glm/`, `xiaomimimo/`, `minimax/`, `azure-openai/`, `gemini/`, `deepseek/`, `grok/`.
 */

/* eslint-disable @typescript-eslint/naming-convention -- wire tool.type literals */

import { platformRuleCatalogEntry } from "../../shared/platformRules";

export interface PlatformTransformRule {
  provider: string;
  /** Exact hostname matches (case-insensitive). */
  domains?: readonly string[];
  /**
   * Match hostname equal to or as a subdomain of these parents (any `*.parent`).
   * Used for hosts like regional Azure endpoints (`*.cognitiveservices.azure.com`).
   */
  domainParents?: readonly string[];
  /** Chat `tools[].type` → tool transform registry key. */
  tools?: Readonly<Record<string, string>>;
  /** Message transform registry key. */
  messages?: string;
  /** Chat completion response transform (OpenAI-shaped body + Anthropic content). */
  responses?: string;
  /** Anthropic Messages SSE buffered rewrite (hosted search normalization). Registry key. */
  anthropicSse?: string;
  /**
   * When true, same-protocol Anthropic SSE applies `anthropicSse` per event while streaming
   * (for row-local fixes). When false, transform runs only on the buffered hosted-search path.
   */
  anthropicSseStream?: boolean;
  /**
   * Protocol that hosted `web_search` needs on this platform. Only a provider of type `openai`
   * (Chat and Responses) may move a request to that protocol; other types stay on their protocol.
   */
  hostedWebSearch?: { wire: "chat" | "responses" };
  /** Outbound Responses JSON sanitize registry key (runs on every request sent to `/responses`). */
  responsesSanitize?: string;
  /**
   * Responses `tools[].type` values the upstream rejects. On an `openai` provider the xAI rule
   * sends such Codex requests to Chat instead, where the tools can be flattened.
   */
  responsesUnsupportedToolTypes?: readonly string[];
  /** Strip client query string from outbound upstream URL when matched (e.g. Gemini rejects unknown params). */
  stripQuery?: boolean;
  /**
   * After hosted-tool transforms: keep only `function` tools plus types listed in `tools`,
   * shim Responses `custom` to string-arg `function`, drop other hosted/built-in tools.
   */
  strictTools?: boolean;
  /** Outbound Chat Completions JSON sanitize registry key (runs after tools/messages transforms). */
  requestSanitize?: string;
  /**
   * Inbound OpenAI Chat Completions JSON sanitize registry key (before Chat→Responses / Chat→Anthropic).
   * e.g. LongCat XML `<longcat_tool_call>` → `message.tool_calls`.
   */
  chatResponseSanitize?: string;
}

/** Legacy name for tooling that matched hosted-tool-only rules (same payload). */
export type HostedToolRule = PlatformTransformRule;

/** Same shape as a full platform rule — messages module used this label before unification. */
export type PlatformMessageRule = PlatformTransformRule;

export const PLATFORM_TRANSFORM_RULES: readonly PlatformTransformRule[] = [
  {
    provider: "glm",
    domains: platformRuleCatalogEntry("glm").domains,
    messages: "glm-flatten-content",
    anthropicSse: "glm-web-search-prime-normalize",
    requestSanitize: "glm-chat-sanitize",
    strictTools: true,
  },
  {
    provider: "xiaomimimo",
    domains: platformRuleCatalogEntry("xiaomimimo").domains,
    tools: { web_search: "mimo-web-search" },
    hostedWebSearch: { wire: "chat" },
    responses: "mimo-annotations-web-search",
    strictTools: true,
  },
  {
    provider: "xiaomimimo-token-plan",
    domainParents: platformRuleCatalogEntry("xiaomimimo-token-plan").domainParents,
    strictTools: true,
  },
  {
    provider: "minimax",
    domains: platformRuleCatalogEntry("minimax").domains,
    requestSanitize: "minimax-chat-sanitize",
    responses: "minimax-reasoning-details",
    strictTools: true,
  },
  {
    provider: "azure-openai",
    domainParents: platformRuleCatalogEntry("azure-openai").domainParents,
    hostedWebSearch: { wire: "responses" },
    responsesSanitize: "azure-responses-sanitize",
    requestSanitize: "azure-chat-sanitize",
    // Chat Completions schema rejects Responses `custom` tools and non-function types.
    strictTools: true,
  },
  {
    provider: "gemini",
    domains: platformRuleCatalogEntry("gemini").domains,
    stripQuery: true,
    requestSanitize: "gemini-chat-sanitize",
    responses: "gemini-thought-tags",
    strictTools: true,
  },
  {
    provider: "deepseek",
    domains: platformRuleCatalogEntry("deepseek").domains,
    requestSanitize: "deepseek-chat-sanitize",
    strictTools: true,
  },
  {
    provider: "longcat",
    domains: platformRuleCatalogEntry("longcat").domains,
    anthropicSse: "longcat-message-start-usage",
    anthropicSseStream: true,
    chatResponseSanitize: "longcat-xml-tool-calls",
    strictTools: true,
  },
  {
    provider: "xai",
    domainParents: platformRuleCatalogEntry("xai").domainParents,
    hostedWebSearch: { wire: "responses" },
    responsesSanitize: "xai-responses-sanitize",
    // Live xAI Responses rejects `custom` and `namespace` tools (HTTP 422).
    responsesUnsupportedToolTypes: ["custom", "namespace"],
    requestSanitize: "xai-chat-sanitize",
    strictTools: true,
  },
];
