/**
 * Path utilities: OpenAI wire detection, provider type checks, and cross-protocol upstream path mapping.
 */

import { googleGenerationModel } from "../shared/googleAIPlatform";
import type { ProviderType } from "../types";

/**
 * True if `originalPath` is a recognized OpenAI Chat Completions endpoint.
 */
export function isOpenAIChatCompletionsWirePath(originalPath: string): boolean {
  return originalPath === "/chat/completions" || originalPath === "/v1/chat/completions";
}

/**
 * True if the provider type is any OpenAI variant (full, chat-only, or Responses-only).
 */
export function isOpenAIType(providerType: ProviderType): boolean {
  return (
    providerType === "openai" ||
    providerType === "openai_chat" ||
    providerType === "openai_responses"
  );
}

/** True when requests to this provider may be sent as Chat Completions. */
export function providerAcceptsChat(providerType: ProviderType): boolean {
  return providerType === "openai" || providerType === "openai_chat";
}

/** True when requests to this provider may be sent as Responses. */
export function providerAcceptsResponses(providerType: ProviderType): boolean {
  return providerType === "openai" || providerType === "openai_responses";
}

export function pathOnly(pathOrUrlPath: string): string {
  const bare = pathOrUrlPath.split("?")[0] || pathOrUrlPath;
  return bare.startsWith("/") ? bare : `/${bare}`;
}

/**
 * True when the request is an LLM inference call that returns token usage in the response.
 * Used to gate writes to `request_metrics` (excludes /models, count_tokens, health checks, etc.).
 */
export function isTokenUsageRequestPath(method: string, path: string): boolean {
  if ((method || "GET").toUpperCase() !== "POST") {
    return false;
  }
  const p = pathOnly(path);
  if (p === "/v1/messages") {
    return true;
  }
  if (isOpenAIChatCompletionsWirePath(p)) {
    return true;
  }
  return p === "/responses" || p === "/v1/responses" || googleGenerationModel(p) !== undefined;
}

/**
 * Maps Anthropic-shape upstream-relative paths (after inbound prefix strip) when the upstream
 * provider speaks OpenAI wire (`providerType` `openai` / `openai_chat`).
 *
 * Canonical Anthropic Messages path is `/v1/messages` only.
 */
export function mapAnthropicWirePathToOpenAiUpstream(path: string, method: string): string {
  const m = (method || "GET").toUpperCase();
  const p = pathOnly(path);
  if (m === "GET" && p === "/v1/models") {
    return "/models";
  }
  if (m === "GET" && p.startsWith("/v1/models/") && p.length > "/v1/models/".length) {
    return `/models${p.slice("/v1/models".length)}`;
  }
  if (m === "POST" && p === "/v1/messages") {
    return "/chat/completions";
  }
  return path;
}

/**
 * Maps OpenAI-shape upstream-relative paths when the upstream provider speaks Anthropic wire.
 *
 * Input paths are client OpenAI wire canonical (e.g. `/models`, `/chat/completions`; not `/v1/models` for models).
 */
export function mapOpenAiWirePathToAnthropicUpstream(path: string, method: string): string {
  const m = (method || "GET").toUpperCase();
  const p = pathOnly(path);
  if (m === "GET" && p === "/models") {
    return "/v1/models";
  }
  if (m === "GET" && p.startsWith("/models/") && p.length > "/models/".length) {
    return `/v1/models${p.slice("/models".length)}`;
  }
  if (m === "POST" && isOpenAIChatCompletionsWirePath(p)) {
    return "/v1/messages";
  }
  return path;
}
