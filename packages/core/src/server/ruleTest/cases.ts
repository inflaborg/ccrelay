/**
 * Neutral rule-test cases and semantic judges. Does not read user request logs.
 */

/* eslint-disable @typescript-eslint/naming-convention -- wire field names */

import type { Provider, ResponsesRequestEcho } from "../../types";
import {
  applyAnthropicSseRowsPlatformTransform,
  parseAnthropicSseRows,
  platformMatchOptions,
} from "../../converter/platform-transforms";
import {
  convertBufferedChatToAnthropic,
  convertBufferedChatToResponses,
  convertBufferedResponsesToAnthropic,
} from "../proxy/responseConversion";
import type { RuleTestCaseId, RuleTestStatus } from "./types";

export const TOOL_NAME = "lookup";
export const TOOL_REQUIRED_FIELD = "city";
export const CUSTOM_TOOL_NAME = "note";

const THINK_TAG_RE = /<\/?(?:think|thought|thinking)>/i;

export interface BuiltCase {
  id: RuleTestCaseId;
  clientPath: string;
  inbound: Record<string, unknown>;
  stream: boolean;
}

export interface JudgeResult {
  status: RuleTestStatus;
  reason?: string;
}

export function defaultIncludeWebSearch(
  providerType: Provider["providerType"],
  requested: boolean | undefined
): boolean {
  if (requested !== undefined) {
    return requested;
  }
  return (
    providerType === "anthropic" ||
    providerType === "openai" ||
    providerType === "openai_chat" ||
    providerType === "openai_responses"
  );
}

export function buildChatCase(modelId: string, stream: boolean): BuiltCase {
  return {
    id: "chat",
    clientPath: "/anthropic/v1/messages",
    stream,
    inbound: {
      model: modelId,
      max_tokens: 64,
      system: [
        {
          type: "text",
          text: "Reply with a short greeting.",
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{ role: "user", content: [{ type: "text", text: "Say hello." }] }],
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      stream,
    },
  };
}

export function buildToolsCase(modelId: string, providerType: Provider["providerType"]): BuiltCase {
  const tools = [
    {
      type: "function",
      name: TOOL_NAME,
      description: "Look up a city.",
      parameters: {
        type: "object",
        oneOf: [
          {
            type: "object",
            properties: { city: { type: "string" } },
            required: ["city"],
          },
          {
            type: "object",
            properties: { city: { type: "string" }, country: { type: "string" } },
            required: ["city"],
          },
        ],
      },
    },
    {
      type: "custom",
      name: CUSTOM_TOOL_NAME,
      description: "Write a short note.",
      format: { type: "text" },
    },
  ];

  if (providerType === "openai") {
    return {
      id: "tools",
      clientPath: "/anthropic/v1/messages",
      stream: false,
      inbound: {
        model: modelId,
        max_tokens: 128,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Call the ${TOOL_NAME} tool with city set to Paris. Do not answer in plain text.`,
              },
            ],
          },
        ],
        tools: [
          {
            name: TOOL_NAME,
            description: "Look up a city.",
            input_schema: {
              type: "object",
              properties: { city: { type: "string" } },
              required: ["city"],
            },
          },
        ],
        tool_choice: { type: "tool", name: TOOL_NAME },
        stream: false,
      },
    };
  }

  return {
    id: "tools",
    clientPath: "/openai/responses",
    stream: false,
    inbound: {
      model: modelId,
      instructions: `Call the ${TOOL_NAME} tool with city set to Paris. Do not answer in plain text.`,
      input: [
        {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "Look up Paris." }],
        },
      ],
      tools,
      tool_choice: "required",
      stream: false,
    },
  };
}

export function buildWebSearchCase(modelId: string): BuiltCase {
  return {
    id: "web_search",
    clientPath: "/anthropic/v1/messages",
    stream: false,
    inbound: {
      model: modelId,
      max_tokens: 512,
      messages: [
        {
          role: "user",
          content: [{ type: "text", text: "Search the web for the capital of France." }],
        },
      ],
      tools: [{ type: "web_search_20250305", name: "web_search" }],
      stream: false,
    },
  };
}

export function buildChatWebSearchCase(modelId: string): BuiltCase {
  return {
    id: "chat_web_search",
    clientPath: "/openai/v1/chat/completions",
    stream: false,
    inbound: {
      model: modelId,
      messages: [{ role: "user", content: "Search the web for the capital of France." }],
      tools: [{ type: "web_search" }],
      max_tokens: 512,
      stream: false,
    },
  };
}

export function buildCodexToolsCase(modelId: string): BuiltCase {
  return {
    id: "codex_tools",
    clientPath: "/openai/responses",
    stream: false,
    inbound: {
      model: modelId,
      input: "Call lookup with city Paris.",
      tools: [
        {
          type: "namespace",
          name: "codex",
          tools: [
            {
              type: "function",
              name: TOOL_NAME,
              description: "Look up a city.",
              parameters: {
                type: "object",
                properties: { city: { type: "string" } },
                required: ["city"],
              },
            },
          ],
        },
      ],
      stream: false,
    },
  };
}

export function outboundDroppedTools(outboundBody: string, inboundHadTools: boolean): boolean {
  if (!inboundHadTools) {
    return false;
  }
  try {
    const parsed = JSON.parse(outboundBody) as Record<string, unknown>;
    return !Array.isArray(parsed.tools) || parsed.tools.length === 0;
  } catch {
    return true;
  }
}

export function outboundDroppedEffort(outboundBody: string): boolean {
  try {
    const parsed = JSON.parse(outboundBody) as Record<string, unknown>;
    if (typeof parsed.reasoning_effort === "string" && parsed.reasoning_effort.length > 0) {
      return false;
    }
    if (parsed.reasoning !== undefined || parsed.thinking !== undefined) {
      return false;
    }
    if (parsed.output_config !== undefined) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function collectText(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectText(item, out);
    }
    return;
  }
  if (!value || typeof value !== "object") {
    return;
  }
  const rec = value as Record<string, unknown>;
  if (typeof rec.text === "string") {
    out.push(rec.text);
  }
  if (typeof rec.content === "string") {
    out.push(rec.content);
  }
  if (rec.content !== undefined && typeof rec.content !== "string") {
    collectText(rec.content, out);
  }
  if (rec.message !== undefined) {
    collectText(rec.message, out);
  }
  if (rec.output !== undefined) {
    collectText(rec.output, out);
  }
  if (rec.choices !== undefined) {
    collectText(rec.choices, out);
  }
}

function clientVisibleText(converted: unknown): string {
  const parts: string[] = [];
  collectText(converted, parts);
  return parts.join("\n");
}

function parseJsonObject(raw: string): Record<string, unknown> | undefined {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function findToolCall(
  converted: unknown
): { name: string; args: Record<string, unknown> | undefined } | undefined {
  if (!converted || typeof converted !== "object") {
    return undefined;
  }
  const rec = converted as Record<string, unknown>;

  if (Array.isArray(rec.content)) {
    for (const block of rec.content) {
      if (!block || typeof block !== "object") {
        continue;
      }
      const b = block as Record<string, unknown>;
      if (b.type === "tool_use" && typeof b.name === "string") {
        const input = b.input;
        return {
          name: b.name,
          args:
            input && typeof input === "object" && !Array.isArray(input)
              ? (input as Record<string, unknown>)
              : undefined,
        };
      }
    }
  }

  if (Array.isArray(rec.output)) {
    for (const item of rec.output) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const o = item as Record<string, unknown>;
      if (o.type === "function_call" && typeof o.name === "string") {
        let args: Record<string, unknown> | undefined;
        if (typeof o.arguments === "string") {
          try {
            const parsed = JSON.parse(o.arguments) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              args = parsed as Record<string, unknown>;
            }
          } catch {
            return { name: o.name, args: undefined };
          }
        }
        return { name: o.name, args };
      }
    }
  }

  if (Array.isArray(rec.choices)) {
    const first: unknown = rec.choices[0];
    if (first && typeof first === "object") {
      const message = (first as Record<string, unknown>).message;
      if (message && typeof message === "object") {
        const toolCalls = (message as Record<string, unknown>).tool_calls;
        if (Array.isArray(toolCalls) && toolCalls[0] && typeof toolCalls[0] === "object") {
          const tc = toolCalls[0] as Record<string, unknown>;
          const fn = tc.function;
          if (fn && typeof fn === "object") {
            const name = (fn as Record<string, unknown>).name;
            const rawArgs = (fn as Record<string, unknown>).arguments;
            if (typeof name === "string") {
              let args: Record<string, unknown> | undefined;
              if (typeof rawArgs === "string") {
                try {
                  const parsed = JSON.parse(rawArgs) as unknown;
                  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    args = parsed as Record<string, unknown>;
                  }
                } catch {
                  return { name, args: undefined };
                }
              }
              return { name, args };
            }
          }
        }
      }
    }
  }

  return undefined;
}

function hasWebSearchEvidence(converted: unknown, raw: string): boolean {
  const blob = `${raw}\n${JSON.stringify(converted ?? {})}`;
  if (
    /web_search_call|web_search_tool_result|server_tool_use|url_citation|num_server_side_tools_used|web_search_calls/i.test(
      blob
    )
  ) {
    return true;
  }
  return /"type"\s*:\s*"web_search_result"/.test(blob);
}

export function convertUpstreamForClient(input: {
  rawBody: string;
  contentType: string | null;
  provider: Provider;
  clientPath: string;
  originalModel: string;
  upstreamWire?: "anthropic" | "chat" | "responses";
  originalResponsesEcho?: ResponsesRequestEcho;
}): unknown {
  const { rawBody, provider, clientPath, originalModel } = input;
  const anthropicClient = clientPath.startsWith("/anthropic/");
  const responsesClient = clientPath.startsWith("/openai/responses");
  const wire = input.upstreamWire;

  if (provider.providerType === "anthropic") {
    if (rawBody.includes("event:") || rawBody.includes("data:")) {
      const rows = applyAnthropicSseRowsPlatformTransform(
        parseAnthropicSseRows(rawBody),
        provider.baseUrl,
        platformMatchOptions(provider)
      );
      const messageStart = rows.find(row => row.data.type === "message_start");
      const text = rows
        .filter(row => row.data.type === "content_block_delta")
        .map(row => {
          const delta = row.data.delta;
          if (delta && typeof delta === "object" && "text" in delta) {
            const textValue = (delta as { text?: unknown }).text;
            return typeof textValue === "string" ? textValue : "";
          }
          return "";
        })
        .join("");
      return {
        type: "message",
        content: text ? [{ type: "text", text }] : [],
        usage:
          messageStart && messageStart.data.message && typeof messageStart.data.message === "object"
            ? (messageStart.data.message as { usage?: unknown }).usage
            : undefined,
        sseRows: rows,
      };
    }
    return parseJsonObject(rawBody) ?? rawBody;
  }

  if (anthropicClient) {
    if (
      wire === "responses" ||
      (wire === undefined &&
        provider.providerType === "openai" &&
        !rawBody.includes("chat.completion"))
    ) {
      return convertBufferedResponsesToAnthropic(rawBody, provider, originalModel);
    }
    return convertBufferedChatToAnthropic(rawBody, provider, originalModel).anthropic;
  }

  if (responsesClient) {
    if (
      wire === "responses" ||
      (wire === undefined &&
        (provider.providerType === "openai" || provider.providerType === "openai_responses"))
    ) {
      return parseJsonObject(rawBody) ?? rawBody;
    }
    return convertBufferedChatToResponses(
      rawBody,
      provider,
      originalModel,
      input.originalResponsesEcho
    );
  }

  if (wire === "responses") {
    const parsed = parseJsonObject(rawBody);
    return parsed ?? rawBody;
  }

  return parseJsonObject(rawBody) ?? rawBody;
}

export function judgeChat(converted: unknown, effortDropped: boolean): JudgeResult {
  const text = clientVisibleText(converted);
  if (!text.trim()) {
    return { status: "fail", reason: "empty_text" };
  }
  if (THINK_TAG_RE.test(text)) {
    return { status: "degraded", reason: "think_tag_leak" };
  }
  if (effortDropped) {
    return { status: "degraded", reason: "effort_dropped" };
  }
  return { status: "pass" };
}

export function judgeTools(converted: unknown, toolsDropped: boolean): JudgeResult {
  if (toolsDropped) {
    return { status: "fail", reason: "tools_dropped" };
  }
  const call = findToolCall(converted);
  if (!call) {
    return { status: "inconclusive", reason: "no_tool_call" };
  }
  if (call.name !== TOOL_NAME) {
    return { status: "fail", reason: "wrong_tool" };
  }
  if (!call.args) {
    return { status: "fail", reason: "invalid_tool_args" };
  }
  if (typeof call.args[TOOL_REQUIRED_FIELD] !== "string" || !call.args[TOOL_REQUIRED_FIELD]) {
    return { status: "fail", reason: "missing_tool_field" };
  }
  return { status: "pass" };
}

export function judgeWebSearch(converted: unknown, rawBody: string): JudgeResult {
  if (hasWebSearchEvidence(converted, rawBody)) {
    return { status: "pass" };
  }
  return { status: "unsupported", reason: "search_not_executed" };
}

export function judgeStreamClientBody(
  clientBody: string,
  providerType: Provider["providerType"]
): JudgeResult {
  if (!clientBody.trim()) {
    return { status: "fail", reason: "empty_stream" };
  }
  if (providerType === "anthropic" || clientBody.includes("message_start")) {
    if (!clientBody.includes("message_start")) {
      return { status: "fail", reason: "stream_order" };
    }
    if (!clientBody.includes("message_stop") && !clientBody.includes("[DONE]")) {
      return { status: "fail", reason: "stream_end" };
    }
    const startIdx = clientBody.indexOf("message_start");
    const slice = clientBody.slice(startIdx, startIdx + 800);
    if (!slice.includes("input_tokens") || !slice.includes("output_tokens")) {
      return { status: "fail", reason: "stream_usage" };
    }
    return { status: "pass" };
  }
  if (!clientBody.includes("data:")) {
    return { status: "fail", reason: "stream_order" };
  }
  return { status: "pass" };
}

export function httpStatusToCaseStatus(status: number): JudgeResult | undefined {
  if (status === 400 || status === 422) {
    return { status: "fail", reason: "upstream_rejected" };
  }
  if (status === 402 || status === 429 || status >= 500) {
    return {
      status: "inconclusive",
      reason: status === 429 || status === 402 ? "rate_limited" : "upstream_error",
    };
  }
  if (status === 401 || status === 403 || status === 404) {
    return { status: "inconclusive", reason: "unreachable" };
  }
  if (status < 200 || status >= 300) {
    return { status: "fail", reason: "upstream_rejected" };
  }
  return undefined;
}
