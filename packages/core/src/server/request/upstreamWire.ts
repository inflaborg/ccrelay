/**
 * Decide which upstream protocol a request is sent in.
 *
 * `providerType` is the protocol the upstream accepts. A client request already in that
 * protocol passes through; any other client protocol is converted. Only `openai` providers
 * (Chat and Responses) let a platform rule or model preference move a request between the two.
 */

import type { ApiSurface, Provider, ProviderType } from "../../types";
import {
  matchHostedToolRuleForBaseUrl,
  platformMatchOptions,
} from "../../converter/platform-transforms";
import { anthropicBodyHasHostedTool, chatBodyHasHostedTool } from "../../converter/hosted-tools";
import { collectResponsesToolsRaw } from "../../converter/adapters/openai-responses-to-chat";
import { maybeUpgradeChatFunctionToolsToResponses } from "../../converter/adapters/openai-chat-to-responses-request";

export type UpstreamWire = "anthropic" | "chat" | "responses";

export interface UpstreamWireDecision {
  wire: UpstreamWire;
  /** Why a rule or model preference chose the wire; absent for plain passthrough or conversion. */
  reason?:
    | "rule_web_search"
    | "claude_web_search"
    | "model_prefers_responses"
    | "responses_tools_unsupported";
}

export function clientWireOf(surface: ApiSurface): UpstreamWire {
  if (surface === "anthropic") {
    return "anthropic";
  }
  return surface === "openai_responses" ? "responses" : "chat";
}

/** Protocol a provider uses when nothing asks for another one. */
export function defaultUpstreamWire(
  providerType: ProviderType,
  client: UpstreamWire
): UpstreamWire {
  switch (providerType) {
    case "anthropic":
      return "anthropic";
    case "openai_chat":
      return "chat";
    case "openai_responses":
      return "responses";
    default:
      // `openai`: Chat and Responses pass through; Claude requests default to Chat.
      return client === "responses" ? "responses" : "chat";
  }
}

function isWebSearchType(typ: unknown): boolean {
  return typeof typ === "string" && (typ === "web_search" || typ.startsWith("web_search"));
}

/** Hosted web search requested in a Chat body: a `web_search*` tool or `web_search_options`. */
export function chatBodyRequestsWebSearch(body: Record<string, unknown>): boolean {
  if (chatBodyHasHostedTool(body, "web_search")) {
    return true;
  }
  const tools = body.tools;
  if (Array.isArray(tools) && tools.some(t => isWebSearchType((t as { type?: unknown })?.type))) {
    return true;
  }
  const options = body.web_search_options;
  return Boolean(options && typeof options === "object");
}

export function anthropicBodyRequestsWebSearch(body: Record<string, unknown>): boolean {
  return anthropicBodyHasHostedTool(body, "web_search");
}

export function responsesBodyRequestsWebSearch(body: Record<string, unknown>): boolean {
  return collectResponsesToolsRaw(body).some(t => isWebSearchType((t as { type?: unknown })?.type));
}

function responsesBodyUsesToolType(
  body: Record<string, unknown>,
  types: readonly string[]
): boolean {
  return collectResponsesToolsRaw(body).some(t => {
    const typ = (t as { type?: unknown })?.type;
    return typeof typ === "string" && types.includes(typ);
  });
}

/**
 * Wire for one inference request. `chatView` is the request expressed as Chat Completions
 * (the client body for Chat clients, the converted body for Claude clients); `responsesBody`
 * is the client body for Responses clients.
 */
export function resolveUpstreamWire(input: {
  provider: Provider;
  clientSurface: ApiSurface;
  chatView?: Record<string, unknown>;
  responsesBody?: Record<string, unknown>;
  anthropicBody?: Record<string, unknown>;
}): UpstreamWireDecision {
  const { provider, clientSurface } = input;
  const client = clientWireOf(clientSurface);
  const fallback: UpstreamWireDecision = {
    wire: defaultUpstreamWire(provider.providerType, client),
  };
  if (provider.providerType !== "openai") {
    return fallback;
  }
  const rule = matchHostedToolRuleForBaseUrl(provider.baseUrl, platformMatchOptions(provider));

  if (client === "responses") {
    const unsupported = rule?.responsesUnsupportedToolTypes;
    if (
      input.responsesBody &&
      unsupported &&
      responsesBodyUsesToolType(input.responsesBody, unsupported)
    ) {
      return { wire: "chat", reason: "responses_tools_unsupported" };
    }
    return fallback;
  }

  const searchWire = rule?.hostedWebSearch?.wire;
  const chatSearch = input.chatView ? chatBodyRequestsWebSearch(input.chatView) : false;
  const claudeSearch = input.anthropicBody
    ? anthropicBodyRequestsWebSearch(input.anthropicBody)
    : false;

  if (client === "chat") {
    return searchWire === "responses" && chatSearch
      ? { wire: "responses", reason: "rule_web_search" }
      : fallback;
  }

  // Claude client on an `openai` provider: Chat by default, Responses when needed.
  if (claudeSearch || chatSearch) {
    if (searchWire === "chat") {
      return fallback;
    }
    return {
      wire: "responses",
      reason: searchWire === "responses" ? "rule_web_search" : "claude_web_search",
    };
  }
  if (
    input.chatView &&
    maybeUpgradeChatFunctionToolsToResponses(stripHostedTools(input.chatView))
  ) {
    return { wire: "responses", reason: "model_prefers_responses" };
  }
  return fallback;
}

/** Model preference looks only at function tools; hosted tools are decided above. */
function stripHostedTools(chat: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(chat.tools)) {
    return chat;
  }
  return {
    ...chat,
    tools: chat.tools.filter(t => (t as { type?: unknown })?.type === "function"),
  };
}
