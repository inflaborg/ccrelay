/**
 * OpenAI Responses API JSON → Chat Completions JSON.
 * Used when the client spoke Chat (or Claude, via Chat) and the upstream replied in Responses.
 */

/* eslint-disable @typescript-eslint/naming-convention -- wire API keys */

import { randomUUID } from "crypto";

import type {
  Annotation,
  OpenAIChatCompletionResponse,
  OpenAIToolCall,
} from "./openai-chat-to-anthropic-response";

function asRecord(val: unknown): Record<string, unknown> | undefined {
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    return undefined;
  }
  return val as Record<string, unknown>;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function collectMessageParts(content: unknown): { text: string; annotations: Annotation[] } {
  const textParts: string[] = [];
  const annotations: Annotation[] = [];
  if (!Array.isArray(content)) {
    return { text: "", annotations };
  }
  for (const block of content) {
    const b = asRecord(block);
    if (!b) {
      continue;
    }
    if (b.type === "output_text" && typeof b.text === "string") {
      textParts.push(b.text);
    }
    const anns = b.annotations;
    if (!Array.isArray(anns)) {
      continue;
    }
    for (const ann of anns) {
      const a = asRecord(ann);
      if (!a) {
        continue;
      }
      const url = typeof a.url === "string" ? a.url : "";
      if (!url) {
        continue;
      }
      annotations.push({
        type: "url_citation",
        url_citation: {
          url,
          title: typeof a.title === "string" ? a.title : "",
        },
      });
    }
  }
  return { text: textParts.join(""), annotations };
}

function reasoningText(output: unknown): string {
  if (!Array.isArray(output)) {
    return "";
  }
  const parts: string[] = [];
  for (const item of output) {
    const o = asRecord(item);
    if (!o || o.type !== "reasoning") {
      continue;
    }
    const summary = o.summary;
    if (Array.isArray(summary)) {
      for (const s of summary) {
        const rec = asRecord(s);
        if (rec && typeof rec.text === "string") {
          parts.push(rec.text);
        }
      }
    }
    if (typeof o.content === "string") {
      parts.push(o.content);
    }
  }
  return parts.join("");
}

function functionCalls(output: unknown): OpenAIToolCall[] {
  if (!Array.isArray(output)) {
    return [];
  }
  const calls: OpenAIToolCall[] = [];
  for (const item of output) {
    const o = asRecord(item);
    if (!o || o.type !== "function_call") {
      continue;
    }
    const id =
      typeof o.call_id === "string" && o.call_id.length > 0
        ? o.call_id
        : typeof o.id === "string" && o.id.length > 0
          ? o.id
          : `call_${randomUUID().replace(/-/g, "")}`;
    const args = typeof o.arguments === "string" ? o.arguments : JSON.stringify(o.arguments ?? {});
    calls.push({
      id,
      type: "function",
      function: {
        name: typeof o.name === "string" ? o.name : "",
        arguments: args,
      },
    });
  }
  return calls;
}

function finishReason(body: Record<string, unknown>, hasTools: boolean): string {
  if (hasTools) {
    return "tool_calls";
  }
  if (body.status === "incomplete") {
    const details = asRecord(body.incomplete_details);
    const reason = typeof details?.reason === "string" ? details.reason : "";
    if (reason === "max_output_tokens" || reason === "max_tokens") {
      return "length";
    }
  }
  return "stop";
}

function mapUsage(usage: unknown): OpenAIChatCompletionResponse["usage"] | undefined {
  const u = asRecord(usage);
  if (!u) {
    return undefined;
  }
  const prompt = finiteNumber(u.input_tokens) ?? finiteNumber(u.prompt_tokens) ?? 0;
  const completion = finiteNumber(u.output_tokens) ?? finiteNumber(u.completion_tokens) ?? 0;
  const total = finiteNumber(u.total_tokens) ?? prompt + completion;
  return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: total };
}

/** Convert a completed Responses API object into a Chat Completions `chat.completion`. */
export function convertResponsesApiJsonToChatCompletion(
  body: Record<string, unknown>,
  originalModel: string
): OpenAIChatCompletionResponse {
  const output = body.output;
  let text = "";
  const annotations: Annotation[] = [];
  if (Array.isArray(output)) {
    for (const item of output) {
      const o = asRecord(item);
      if (!o || o.type !== "message") {
        continue;
      }
      const parts = collectMessageParts(o.content);
      text += parts.text;
      annotations.push(...parts.annotations);
    }
  }
  const toolCalls = functionCalls(output);
  const reasoning = reasoningText(output);
  const message: OpenAIChatCompletionResponse["choices"][0]["message"] = {
    role: "assistant",
    content: text,
  };
  if (toolCalls.length > 0) {
    message.tool_calls = toolCalls;
  }
  if (reasoning.length > 0) {
    message.reasoning_content = reasoning;
  }
  if (annotations.length > 0) {
    message.annotations = annotations;
  }

  const created =
    finiteNumber(body.created_at) ?? finiteNumber(body.created) ?? Math.floor(Date.now() / 1000);
  const id =
    typeof body.id === "string" && body.id.length > 0
      ? body.id.replace(/^resp_/, "chatcmpl_")
      : `chatcmpl_${randomUUID().replace(/-/g, "")}`;

  return {
    id,
    object: "chat.completion",
    created,
    model: typeof body.model === "string" && body.model.length > 0 ? body.model : originalModel,
    choices: [
      {
        index: 0,
        message,
        finish_reason: finishReason(body, toolCalls.length > 0),
      },
    ],
    usage: mapUsage(body.usage),
  };
}
