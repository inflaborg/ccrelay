/**
 * SSE formatters: OpenAI Responses API events and Chat Completions synthetic chunks.
 */

/* eslint-disable @typescript-eslint/naming-convention */

import { randomUUID } from "crypto";
import type {
  AnthropicMessageResponse,
  OpenAIChatCompletionResponse,
} from "../adapters/openai-chat-to-anthropic-response";
import type { OpenAIResponsesApiObject } from "../adapters/openai-chat-to-responses";

/** Chars per synthetic delta chunk when upstream is non-streaming. */
const SSE_TEXT_CHUNK = 64;

function appendResponsesSseEvent(
  lines: string[],
  nextSeq: () => number,
  obj: Record<string, unknown>
): void {
  const eventType = typeof obj.type === "string" ? obj.type : "message";
  const json = JSON.stringify({ ...obj, sequence_number: nextSeq() });
  lines.push(`event: ${eventType}\ndata: ${json}\n\n`);
}

/**
 * Synthesize OpenAI Responses API SSE for clients that sent `stream: true` (e.g. Codex).
 * Cross-protocol path uses non-streaming upstream. Emits per-item events for every
 * `response.output` entry (message, function_call, etc.) so tool runners see tool calls
 * in the stream, not only inside the final `response.completed`.
 */
export function formatOpenAIResponsesSse(response: OpenAIResponsesApiObject): string {
  if (!response.output || response.output.length === 0) {
    return formatOpenAIResponsesSseMinimal(response);
  }
  return formatOpenAIResponsesSseFullStream(response);
}

function formatOpenAIResponsesSseMinimal(response: OpenAIResponsesApiObject): string {
  let sequence_number = 0;
  const lines: string[] = [];
  const nextSeq = () => sequence_number++;
  const createdResponse = { ...response, status: "in_progress" as const, output: [] as unknown[] };
  appendResponsesSseEvent(lines, nextSeq, { type: "response.created", response: createdResponse });
  appendResponsesSseEvent(lines, nextSeq, {
    type: "response.in_progress",
    response: { ...createdResponse },
  });
  appendResponsesSseEvent(lines, nextSeq, { type: "response.completed", response });
  lines.push("data: [DONE]\n\n");
  return lines.join("");
}

function formatOpenAIResponsesSseFullStream(response: OpenAIResponsesApiObject): string {
  let sequence_number = 0;
  const lines: string[] = [];
  const nextSeq = () => sequence_number++;
  const push = (obj: Record<string, unknown>) => appendResponsesSseEvent(lines, nextSeq, obj);

  const createdResponse = { ...response, status: "in_progress" as const, output: [] as unknown[] };
  push({ type: "response.created", response: createdResponse });
  push({ type: "response.in_progress", response: { ...createdResponse } });

  for (let outputIndex = 0; outputIndex < response.output.length; outputIndex++) {
    const item = response.output[outputIndex];
    if (!item || typeof item !== "object") {
      continue;
    }
    const itemType = (item as { type?: string }).type;
    if (itemType === "message") {
      pushMessageOutputItemSse(push, item, outputIndex);
    } else if (itemType === "function_call") {
      pushFunctionCallOutputItemSse(push, item, outputIndex);
    } else {
      push({
        type: "response.output_item.added",
        item,
        output_index: outputIndex,
      });
      push({
        type: "response.output_item.done",
        item,
        output_index: outputIndex,
      });
    }
  }

  push({ type: "response.completed", response });
  lines.push("data: [DONE]\n\n");
  return lines.join("");
}

function pushMessageOutputItemSse(
  push: (obj: Record<string, unknown>) => void,
  item: object,
  outputIndex: number
): void {
  const m = item as { id?: string; content?: Array<{ type?: string; text?: string }> };
  const itemId =
    typeof m.id === "string" && m.id.length > 0 ? m.id : `msg_${randomUUID().replace(/-/g, "")}`;
  let text = "";
  for (const c of m.content ?? []) {
    if (c.type === "output_text" && typeof c.text === "string") {
      text += c.text;
    }
  }
  const inProgressMessage = {
    type: "message",
    id: itemId,
    role: "assistant",
    status: "in_progress",
    content: [] as unknown[],
  };
  push({
    type: "response.output_item.added",
    item: inProgressMessage,
    output_index: outputIndex,
  });
  if (text.length > 0) {
    push({
      type: "response.content_part.added",
      item_id: itemId,
      content_index: 0,
      output_index: outputIndex,
      part: { type: "output_text", text: "", annotations: [] },
    });
    for (let i = 0; i < text.length; i += SSE_TEXT_CHUNK) {
      const delta = text.slice(i, i + SSE_TEXT_CHUNK);
      push({
        type: "response.output_text.delta",
        item_id: itemId,
        content_index: 0,
        output_index: outputIndex,
        delta,
        logprobs: [] as unknown[],
      });
    }
    push({
      type: "response.output_text.done",
      item_id: itemId,
      content_index: 0,
      output_index: outputIndex,
      text,
      logprobs: [] as unknown[],
    });
    push({
      type: "response.content_part.done",
      item_id: itemId,
      content_index: 0,
      output_index: outputIndex,
      part: { type: "output_text", text, annotations: [] },
    });
  }
  push({
    type: "response.output_item.done",
    item,
    output_index: outputIndex,
  });
}

function pushFunctionCallOutputItemSse(
  push: (obj: Record<string, unknown>) => void,
  item: object,
  outputIndex: number
): void {
  const fc = item as {
    type: string;
    id: string;
    name: string;
    namespace?: string;
    arguments: string;
    call_id?: string;
    status?: string;
  };
  const itemId =
    typeof fc.id === "string" && fc.id.length > 0 ? fc.id : `fc_${randomUUID().replace(/-/g, "")}`;
  const fullArgs = typeof fc.arguments === "string" ? fc.arguments : "";
  const inProgress = {
    type: "function_call" as const,
    id: itemId,
    name: fc.name,
    ...(typeof fc.namespace === "string" && fc.namespace.length > 0
      ? { namespace: fc.namespace }
      : {}),
    call_id: fc.call_id ?? itemId,
    status: "in_progress" as const,
    arguments: "",
  };
  push({
    type: "response.output_item.added",
    item: inProgress,
    output_index: outputIndex,
  });
  for (let i = 0; i < fullArgs.length; i += SSE_TEXT_CHUNK) {
    const delta = fullArgs.slice(i, i + SSE_TEXT_CHUNK);
    push({
      type: "response.function_call_arguments.delta",
      item_id: itemId,
      output_index: outputIndex,
      delta,
    });
  }
  push({
    type: "response.function_call_arguments.done",
    item_id: itemId,
    output_index: outputIndex,
    arguments: fullArgs,
  });
  push({
    type: "response.output_item.done",
    item,
    output_index: outputIndex,
  });
}

/**
 * Synthesize OpenAI Chat Completions SSE for clients that sent `stream: true` during
 * cross-protocol conversion (upstream returned non-streaming JSON).
 *
 * Emits:
 * 1. Initial chunk with role: "assistant" and empty content
 * 2. Content text delta chunks (SSE_TEXT_CHUNK chars each)
 * 3. Thinking delta chunks (if present)
 * 4. Tool call chunks: first chunk has name + empty arguments, subsequent chunks have argument deltas
 * 5. Final chunk with finish_reason and usage
 * 6. [DONE]
 */
export function formatOpenAIChatCompletionsSse(response: OpenAIChatCompletionResponse): string {
  const choice = response.choices?.[0];
  if (!choice) {
    return `data: ${JSON.stringify({
      id: response.id,
      object: "chat.completion.chunk",
      created: response.created,
      model: response.model,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    })}\n\ndata: [DONE]\n\n`;
  }

  const message = choice.message;
  const lines: string[] = [];
  const baseChunk = {
    id: response.id,
    object: "chat.completion.chunk" as const,
    created: response.created,
    model: response.model,
  };

  const push = (delta: Record<string, unknown>, finishReason: string | null = null): void => {
    lines.push(
      `data: ${JSON.stringify({
        ...baseChunk,
        choices: [{ index: 0, delta, finish_reason: finishReason }],
      })}\n\n`
    );
  };

  // 1. Initial chunk with role
  push({ role: "assistant", content: "" });

  // 2. Text content deltas
  const text = typeof message.content === "string" ? message.content : "";
  if (text.length > 0) {
    for (let i = 0; i < text.length; i += SSE_TEXT_CHUNK) {
      push({ content: text.slice(i, i + SSE_TEXT_CHUNK) });
    }
  }
  if (message.annotations && message.annotations.length > 0) {
    push({ annotations: message.annotations });
  }

  // 3. Thinking / reasoning deltas
  if (message.thinking?.content) {
    const thinkingText = message.thinking.content;
    for (let i = 0; i < thinkingText.length; i += SSE_TEXT_CHUNK) {
      push({
        thinking: {
          content: thinkingText.slice(i, i + SSE_TEXT_CHUNK),
          ...(i === 0 && message.thinking.signature
            ? { signature: message.thinking.signature }
            : {}),
        },
      });
    }
  }
  if (message.reasoning_content) {
    const reasoningText = message.reasoning_content;
    for (let i = 0; i < reasoningText.length; i += SSE_TEXT_CHUNK) {
      push({ reasoning_content: reasoningText.slice(i, i + SSE_TEXT_CHUNK) });
    }
  }

  // 4. Tool call deltas
  const toolCalls = message.tool_calls ?? [];
  for (let tcIndex = 0; tcIndex < toolCalls.length; tcIndex++) {
    const tc = toolCalls[tcIndex];
    const fullArgs = tc.function.arguments ?? "";

    // First chunk: tool call metadata with empty arguments
    push({
      tool_calls: [
        {
          index: tcIndex,
          id: tc.id,
          type: "function",
          function: { name: tc.function.name, arguments: "" },
          ...(tc.extra_content ? { extra_content: tc.extra_content } : {}),
        },
      ],
    });

    // Argument deltas
    if (fullArgs.length > 0) {
      for (let i = 0; i < fullArgs.length; i += SSE_TEXT_CHUNK) {
        push({
          tool_calls: [
            {
              index: tcIndex,
              function: { arguments: fullArgs.slice(i, i + SSE_TEXT_CHUNK) },
            },
          ],
        });
      }
    }
  }

  // 5. Final chunk with finish_reason
  const finishReason =
    choice.finish_reason === "tool_calls" || choice.finish_reason === "length"
      ? choice.finish_reason
      : "stop";
  push({}, finishReason);

  // 6. Usage chunk (as a separate final data event)
  if (response.usage) {
    lines.push(
      `data: ${JSON.stringify({
        ...baseChunk,
        choices: [],
        usage: {
          prompt_tokens: response.usage.prompt_tokens,
          completion_tokens: response.usage.completion_tokens,
          total_tokens: response.usage.total_tokens,
        },
      })}\n\n`
    );
  }

  // 7. DONE
  lines.push("data: [DONE]\n\n");
  return lines.join("");
}

/** Parsed upstream error fields for cross-protocol SSE error projection. */
export interface UpstreamSseErrorInfo {
  message: string;
  code: string;
  type?: string;
}

const UPSTREAM_ERROR_BODY_MAX = 2000;

function errorInfoFromParsed(
  parsed: Record<string, unknown>,
  status: number
): UpstreamSseErrorInfo | null {
  const err = parsed.error;
  if (err && typeof err === "object") {
    const e = err as Record<string, unknown>;
    const message =
      (typeof e.message === "string" ? e.message : null) ??
      (typeof parsed.message === "string" ? parsed.message : null);
    if (message) {
      return {
        message,
        code: typeof e.code === "string" ? e.code : String(status),
        type: typeof e.type === "string" ? e.type : undefined,
      };
    }
  }
  if (typeof parsed.message === "string") {
    return {
      message: parsed.message,
      code: String(status),
      type: typeof parsed.type === "string" ? parsed.type : undefined,
    };
  }
  return null;
}

/**
 * Extract error message/code from upstream SSE-wrapped or JSON error bodies.
 */
export function extractUpstreamSseError(body: string, status: number): UpstreamSseErrorInfo {
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) {
      continue;
    }
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") {
      continue;
    }
    try {
      const parsed = JSON.parse(payload) as Record<string, unknown>;
      const info = errorInfoFromParsed(parsed, status);
      if (info) {
        return info;
      }
    } catch {
      /* try next line */
    }
  }

  const trimmedBody = body.trim();
  if (trimmedBody.length > 0) {
    try {
      const parsed = JSON.parse(trimmedBody) as Record<string, unknown>;
      const info = errorInfoFromParsed(parsed, status);
      if (info) {
        return info;
      }
    } catch {
      /* fall through */
    }
  }

  const truncated =
    body.length > UPSTREAM_ERROR_BODY_MAX ? `${body.slice(0, UPSTREAM_ERROR_BODY_MAX)}...` : body;
  return {
    message: truncated.length > 0 ? truncated : `HTTP ${status}`,
    code: String(status),
    type: "api_error",
  };
}

/** Anthropic Messages API SSE error stream (error + message_stop). */
export function formatAnthropicSseError(_status: number, message: string, type?: string): string {
  const errorType = type ?? "api_error";
  const lines: string[] = [];
  lines.push(
    `event: error\ndata: ${JSON.stringify({ type: "error", error: { type: errorType, message } })}\n\n`
  );
  lines.push(`event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`);
  return lines.join("");
}

function appendAnthropicSseEvent(
  lines: string[],
  eventName: string,
  data: Record<string, unknown>
): void {
  lines.push(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
}

/**
 * Synthesize Anthropic Messages SSE for clients that sent `stream: true` while
 * cross-protocol conversion forced a non-streaming upstream JSON message.
 */
export function formatAnthropicMessageSse(message: AnthropicMessageResponse): string {
  const lines: string[] = [];
  const push = (eventName: string, data: Record<string, unknown>) =>
    appendAnthropicSseEvent(lines, eventName, data);

  push("message_start", {
    type: "message_start",
    message: {
      id: message.id,
      type: "message",
      role: "assistant",
      model: message.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: {
        input_tokens: message.usage?.input_tokens ?? 0,
        output_tokens: 0,
        ...(message.usage?.cache_read_input_tokens !== undefined
          ? { cache_read_input_tokens: message.usage.cache_read_input_tokens }
          : {}),
        ...(message.usage?.cache_creation_input_tokens !== undefined
          ? { cache_creation_input_tokens: message.usage.cache_creation_input_tokens }
          : {}),
      },
    },
  });

  const blocks = Array.isArray(message.content) ? message.content : [];
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    if (!block || typeof block !== "object") {
      continue;
    }
    if (block.type === "text") {
      push("content_block_start", {
        type: "content_block_start",
        index,
        content_block: { type: "text", text: "" },
      });
      const text = typeof block.text === "string" ? block.text : "";
      for (let i = 0; i < text.length; i += SSE_TEXT_CHUNK) {
        push("content_block_delta", {
          type: "content_block_delta",
          index,
          delta: { type: "text_delta", text: text.slice(i, i + SSE_TEXT_CHUNK) },
        });
      }
      push("content_block_stop", { type: "content_block_stop", index });
      continue;
    }
    if (block.type === "thinking") {
      push("content_block_start", {
        type: "content_block_start",
        index,
        content_block: {
          type: "thinking",
          thinking: "",
          ...(typeof block.signature === "string" ? { signature: block.signature } : {}),
        },
      });
      const thinking = typeof block.thinking === "string" ? block.thinking : "";
      for (let i = 0; i < thinking.length; i += SSE_TEXT_CHUNK) {
        push("content_block_delta", {
          type: "content_block_delta",
          index,
          delta: { type: "thinking_delta", thinking: thinking.slice(i, i + SSE_TEXT_CHUNK) },
        });
      }
      push("content_block_stop", { type: "content_block_stop", index });
      continue;
    }
    // tool_use / server_tool_use: Anthropic clients accumulate input ONLY from
    // input_json_delta (content_block_start.input is a placeholder {}). Emitting the
    // full input on start with no deltas causes Claude Code / Anthropic SDK to see {}.
    if (block.type === "tool_use" || block.type === "server_tool_use") {
      const input =
        block.input && typeof block.input === "object" && !Array.isArray(block.input)
          ? block.input
          : {};
      push("content_block_start", {
        type: "content_block_start",
        index,
        content_block: {
          type: block.type,
          id: block.id,
          name: block.name,
          input: {},
        },
      });
      const fullArgs = JSON.stringify(input);
      if (fullArgs.length > 0) {
        for (let i = 0; i < fullArgs.length; i += SSE_TEXT_CHUNK) {
          push("content_block_delta", {
            type: "content_block_delta",
            index,
            delta: {
              type: "input_json_delta",
              partial_json: fullArgs.slice(i, i + SSE_TEXT_CHUNK),
            },
          });
        }
      }
      push("content_block_stop", { type: "content_block_stop", index });
      continue;
    }

    // Other blocks (e.g. web_search_tool_result): emit as complete blocks (no deltas)
    push("content_block_start", {
      type: "content_block_start",
      index,
      content_block: block,
    });
    push("content_block_stop", { type: "content_block_stop", index });
  }

  push("message_delta", {
    type: "message_delta",
    delta: {
      stop_reason: message.stop_reason ?? "end_turn",
      stop_sequence: message.stop_sequence ?? null,
    },
    usage: {
      output_tokens: message.usage?.output_tokens ?? 0,
    },
  });
  push("message_stop", { type: "message_stop" });
  return lines.join("");
}

/** OpenAI Chat Completions SSE error stream (data error + [DONE]). */
export function formatOpenAIChatSseError(status: number, message: string, code?: string): string {
  const errorCode = code ?? String(status);
  const lines: string[] = [];
  lines.push(
    `data: ${JSON.stringify({ error: { message, type: "server_error", code: errorCode } })}\n\n`
  );
  lines.push("data: [DONE]\n\n");
  return lines.join("");
}

/**
 * OpenAI Responses API SSE error stream: lifecycle shells + top-level error event +
 * response.failed + [DONE].
 */
export function formatOpenAIResponsesSseError(
  status: number,
  message: string,
  code?: string,
  model?: string
): string {
  let sequence_number = 0;
  const lines: string[] = [];
  const nextSeq = () => sequence_number++;
  const push = (obj: Record<string, unknown>) => appendResponsesSseEvent(lines, nextSeq, obj);

  const errorCode = code ?? String(status);
  const responseId = `resp_${randomUUID().replace(/-/g, "")}`;
  const modelName = model ?? "unknown";
  const createdResponse = {
    id: responseId,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "in_progress" as const,
    model: modelName,
    output: [] as unknown[],
    error: null,
  };

  push({ type: "response.created", response: createdResponse });
  push({ type: "response.in_progress", response: { ...createdResponse } });

  const errSeq = nextSeq();
  lines.push(
    `event: error\ndata: ${JSON.stringify({ type: "error", code: errorCode, message, sequence_number: errSeq })}\n\n`
  );

  push({
    type: "response.failed",
    response: {
      ...createdResponse,
      status: "failed",
      error: { code: errorCode, message },
    },
  });

  lines.push("data: [DONE]\n\n");
  return lines.join("");
}
