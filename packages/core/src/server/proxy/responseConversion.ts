/**
 * Buffered upstream responses converted into the client wire format.
 * The proxy executor and the platform-rule test share these functions.
 */

import {
  aggregateOpenAiChatSseToCompletion,
  convertChatCompletionToResponses,
  convertResponseToAnthropic,
  convertResponsesApiJsonToAnthropicMessageResponse,
  convertResponsesApiJsonToChatCompletion,
  extractResponsesObjectFromSse,
  isOpenAIResponsesApiResultBody,
  parseSseDataPayloads,
  type OpenAIChatCompletionResponse,
} from "../../converter";
import type { ResponsesRequestEcho } from "../../converter";
import {
  applyPlatformChatResponseSanitize,
  applyPlatformResponseTransforms,
  platformMatchOptions,
} from "../../converter/platform-transforms";
import { azureResponsesWebSearchResponseTransform } from "../../converter/platform-transforms/azure-openai/responses-web-search";
import type { Provider } from "../../types";

/** Message of the first `error` payload in a buffered SSE body, if any. */
export function firstSseErrorMessage(body: string): string | undefined {
  for (const payload of parseSseDataPayloads(body)) {
    const err = payload.error;
    if (typeof err === "string") {
      return err;
    }
    if (err && typeof err === "object") {
      const msg = (err as Record<string, unknown>).message;
      return typeof msg === "string" ? msg : JSON.stringify(err);
    }
  }
  return undefined;
}

/**
 * Buffered upstream Chat body → `chat.completion`. Accepts plain JSON and SSE (full completion
 * in a `data:` line or `chat.completion.chunk` deltas) since some upstreams ignore `stream: false`.
 */
export function parseBufferedChatCompletion(body: string): OpenAIChatCompletionResponse {
  if (body.trimStart().startsWith("{")) {
    try {
      return JSON.parse(body) as OpenAIChatCompletionResponse;
    } catch {
      /* fall through to SSE parsing */
    }
  }
  const aggregated = aggregateOpenAiChatSseToCompletion(body);
  if (aggregated) {
    return aggregated;
  }
  const upstreamError = firstSseErrorMessage(body);
  throw new Error(
    upstreamError
      ? `Upstream stream error: ${upstreamError}`
      : "Upstream body is neither a chat.completion JSON nor a Chat SSE stream"
  );
}

/** Buffered upstream Responses body (JSON or SSE) → final Responses API object. */
export function parseBufferedResponsesObject(body: string): Record<string, unknown> {
  if (body.trimStart().startsWith("{")) {
    try {
      return JSON.parse(body) as Record<string, unknown>;
    } catch {
      /* fall through to SSE parsing */
    }
  }
  const extracted = extractResponsesObjectFromSse(body);
  if (extracted) {
    return extracted;
  }
  const upstreamError = firstSseErrorMessage(body);
  throw new Error(
    upstreamError
      ? `Upstream stream error: ${upstreamError}`
      : "Upstream body has no completed Responses API object"
  );
}

/** Upstream Chat Completions JSON → Anthropic message, including platform response transforms. */
export function convertBufferedChatToAnthropic(
  responseBody: string,
  provider: Provider,
  originalModel: string | undefined
): {
  anthropic: ReturnType<typeof convertResponseToAnthropic>;
  openai: OpenAIChatCompletionResponse;
} {
  const openaiResponse = parseBufferedChatCompletion(responseBody);
  applyPlatformChatResponseSanitize(
    openaiResponse as unknown as Record<string, unknown>,
    provider.baseUrl,
    platformMatchOptions(provider)
  );
  const anthropicResponse = convertResponseToAnthropic(openaiResponse, originalModel || "none");
  anthropicResponse.content = applyPlatformResponseTransforms(
    openaiResponse as unknown as Record<string, unknown>,
    anthropicResponse.content,
    provider.baseUrl,
    platformMatchOptions(provider)
  );
  return { anthropic: anthropicResponse, openai: openaiResponse };
}

/** Upstream Responses JSON → Anthropic message, including platform response transforms. */
export function convertBufferedResponsesToAnthropic(
  responseBody: string,
  provider: Provider,
  originalModel: string | undefined
): ReturnType<typeof convertResponsesApiJsonToAnthropicMessageResponse> {
  const parsed = parseBufferedResponsesObject(responseBody);
  if (!isOpenAIResponsesApiResultBody(parsed)) {
    throw new Error("Response is not a valid Responses API JSON object");
  }
  const anthropicResponse = convertResponsesApiJsonToAnthropicMessageResponse(
    parsed,
    originalModel || "none"
  );
  anthropicResponse.content = applyPlatformResponseTransforms(
    parsed,
    anthropicResponse.content,
    provider.baseUrl,
    platformMatchOptions(provider)
  );
  anthropicResponse.content = azureResponsesWebSearchResponseTransform(
    parsed,
    anthropicResponse.content
  );
  return anthropicResponse;
}

/** Upstream Responses JSON → Chat Completions JSON. */
export function convertBufferedResponsesToChat(
  responseBody: string,
  originalModel: string | undefined
): OpenAIChatCompletionResponse {
  const parsed = parseBufferedResponsesObject(responseBody);
  if (!isOpenAIResponsesApiResultBody(parsed)) {
    throw new Error("Response is not a valid Responses API JSON object");
  }
  return convertResponsesApiJsonToChatCompletion(parsed, originalModel || "none");
}

/** Upstream Chat Completions JSON → OpenAI Responses JSON, including platform response sanitization. */
export function convertBufferedChatToResponses(
  responseBody: string,
  provider: Provider,
  originalModel: string | undefined,
  echo: ResponsesRequestEcho | undefined
): ReturnType<typeof convertChatCompletionToResponses> {
  const openaiResponse = parseBufferedChatCompletion(responseBody);
  applyPlatformChatResponseSanitize(
    openaiResponse as unknown as Record<string, unknown>,
    provider.baseUrl,
    platformMatchOptions(provider)
  );
  return convertChatCompletionToResponses(openaiResponse, originalModel || "none", echo);
}
