/**
 * OpenAI Responses SSE → Chat Completions SSE.
 * Live conversion for Responses-only upstreams when the client asked to stream and the
 * request is not a hosted search (search stays buffered so result blocks stay complete).
 */

/* eslint-disable @typescript-eslint/naming-convention -- wire API keys */

import { randomUUID } from "crypto";

export interface ResponsesToChatSseState {
  id: string;
  model: string;
  created: number;
  started: boolean;
  finished: boolean;
  toolIndexByItem: Map<string, number>;
  nextToolIndex: number;
  hadToolCalls: boolean;
  errorMessage?: string;
}

export function createResponsesToChatSseState(model: string): ResponsesToChatSseState {
  return {
    id: `chatcmpl_${randomUUID().replace(/-/g, "")}`,
    model: model || "",
    created: Math.floor(Date.now() / 1000),
    started: false,
    finished: false,
    toolIndexByItem: new Map(),
    nextToolIndex: 0,
    hadToolCalls: false,
  };
}

function chunk(
  state: ResponsesToChatSseState,
  delta: Record<string, unknown>,
  finishReason: string | null = null,
  usage?: Record<string, unknown>
): string {
  const payload: Record<string, unknown> = {
    id: state.id,
    object: "chat.completion.chunk",
    created: state.created,
    model: state.model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
  if (usage) {
    payload.usage = usage;
    payload.choices = [];
  }
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function ensureStarted(state: ResponsesToChatSseState, out: string[]): void {
  if (state.started) {
    return;
  }
  state.started = true;
  out.push(chunk(state, { role: "assistant", content: "" }));
}

function asRecord(val: unknown): Record<string, unknown> | undefined {
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    return undefined;
  }
  return val as Record<string, unknown>;
}

function usageFromResponse(
  response: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  const usage = asRecord(response?.usage);
  if (!usage) {
    return undefined;
  }
  const prompt = typeof usage.input_tokens === "number" ? usage.input_tokens : 0;
  const completion = typeof usage.output_tokens === "number" ? usage.output_tokens : 0;
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: typeof usage.total_tokens === "number" ? usage.total_tokens : prompt + completion,
  };
}

function finishFromResponse(
  state: ResponsesToChatSseState,
  response: Record<string, unknown> | undefined
): string {
  if (state.hadToolCalls) {
    return "tool_calls";
  }
  if (response?.status === "incomplete") {
    const details = asRecord(response.incomplete_details);
    const reason = typeof details?.reason === "string" ? details.reason : "";
    if (reason === "max_output_tokens" || reason === "max_tokens") {
      return "length";
    }
  }
  return "stop";
}

/** Convert one Responses SSE `data:` JSON payload into zero or more Chat SSE events. */
export function processResponsesSsePayloadToChat(
  state: ResponsesToChatSseState,
  payload: Record<string, unknown>
): string[] {
  if (state.finished) {
    return [];
  }
  const out: string[] = [];
  const typ = typeof payload.type === "string" ? payload.type : "";

  if (typ === "error" || payload.error) {
    const err = asRecord(payload.error) ?? payload;
    const message =
      typeof err.message === "string" ? err.message : JSON.stringify(payload.error ?? payload);
    state.errorMessage = message;
    state.finished = true;
    out.push(`data: ${JSON.stringify({ error: { message, type: "server_error" } })}\n\n`);
    out.push("data: [DONE]\n\n");
    return out;
  }

  if (typ === "response.created" || typ === "response.in_progress") {
    const response = asRecord(payload.response);
    if (response && typeof response.model === "string" && response.model.length > 0) {
      state.model = response.model;
    }
    if (response && typeof response.id === "string") {
      state.id = response.id.replace(/^resp_/, "chatcmpl_");
    }
    ensureStarted(state, out);
    return out;
  }

  if (typ === "response.output_item.added") {
    const item = asRecord(payload.item);
    if (item?.type === "function_call") {
      ensureStarted(state, out);
      const itemId =
        typeof item.id === "string"
          ? item.id
          : typeof item.call_id === "string"
            ? item.call_id
            : `item_${state.nextToolIndex}`;
      const index = state.nextToolIndex++;
      state.toolIndexByItem.set(itemId, index);
      if (typeof item.call_id === "string") {
        state.toolIndexByItem.set(item.call_id, index);
      }
      state.hadToolCalls = true;
      out.push(
        chunk(state, {
          tool_calls: [
            {
              index,
              id: typeof item.call_id === "string" ? item.call_id : itemId,
              type: "function",
              function: {
                name: typeof item.name === "string" ? item.name : "",
                arguments: "",
              },
            },
          ],
        })
      );
    }
    return out;
  }

  if (typ === "response.output_text.delta" && typeof payload.delta === "string") {
    ensureStarted(state, out);
    if (payload.delta.length > 0) {
      out.push(chunk(state, { content: payload.delta }));
    }
    return out;
  }

  if (
    (typ === "response.reasoning_summary_text.delta" || typ === "response.reasoning_text.delta") &&
    typeof payload.delta === "string"
  ) {
    ensureStarted(state, out);
    if (payload.delta.length > 0) {
      out.push(chunk(state, { reasoning_content: payload.delta }));
    }
    return out;
  }

  if (typ === "response.function_call_arguments.delta" && typeof payload.delta === "string") {
    ensureStarted(state, out);
    const key =
      typeof payload.item_id === "string"
        ? payload.item_id
        : typeof payload.call_id === "string"
          ? payload.call_id
          : "";
    const index = state.toolIndexByItem.get(key) ?? 0;
    out.push(
      chunk(state, {
        tool_calls: [{ index, function: { arguments: payload.delta } }],
      })
    );
    return out;
  }

  if (typ === "response.completed" || typ === "response.incomplete") {
    ensureStarted(state, out);
    const response = asRecord(payload.response);
    const finish = finishFromResponse(state, response);
    out.push(chunk(state, {}, finish));
    const usage = usageFromResponse(response);
    if (usage) {
      out.push(chunk(state, {}, null, usage));
    }
    out.push("data: [DONE]\n\n");
    state.finished = true;
    return out;
  }

  return out;
}

/** Close a stream that ended without `response.completed`. */
export function flushResponsesSseToChat(state: ResponsesToChatSseState): string[] {
  if (state.finished) {
    return [];
  }
  const out: string[] = [];
  ensureStarted(state, out);
  out.push(chunk(state, {}, state.hadToolCalls ? "tool_calls" : "stop"));
  out.push("data: [DONE]\n\n");
  state.finished = true;
  return out;
}
