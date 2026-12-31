/**
 * Echo helpers and OpenAI Responses API request -> Chat Completions request (wire hub).
 */

/* eslint-disable @typescript-eslint/naming-convention -- OpenAI Responses API wire names */

import type { ResponsesRequestEcho } from "../../types";
import type {
  OpenAIContent,
  OpenAIMessage,
  OpenAIMessageRequest,
  OpenAITool,
  OpenAIToolChoice,
} from "./anthropic-to-openai-chat-request";
import { assignOpenAiChatMaxOutput } from "../rules/openai-chat-model-rules";
import { normalizeOpenAiToolCallArgumentsString } from "../rules/openai-tool-call-arguments";
import { customToFunctionShim } from "../platform-transforms/openai-chat-strict-tools";
import { isOpenAIChatCompletionsRequest } from "./openai-chat-to-anthropic-request";
import {
  aliasForNamespacedTool,
  buildResponsesToolNameAliasMap,
  type ResponsesToolNameAliasMap,
} from "./responses-tool-namespace";

/** Collect tools for Responses echo: `function` defs, nested `namespace` bundles (inner tools), and hosted tools (web_search, etc.). */
export function extractFunctionToolsForEcho(tools: unknown): unknown[] {
  if (!Array.isArray(tools)) {
    return [];
  }
  const out: unknown[] = [];
  for (const t of tools) {
    if (!t || typeof t !== "object") {
      continue;
    }
    const o = t as Record<string, unknown>;
    if (o.type === "function") {
      out.push(t);
      continue;
    }
    if (o.type === "namespace" && Array.isArray(o.tools)) {
      for (const inner of o.tools as unknown[]) {
        if (
          inner &&
          typeof inner === "object" &&
          typeof (inner as { type?: string }).type === "string"
        ) {
          out.push(inner);
        }
      }
      continue;
    }
    if (typeof o.type === "string") {
      out.push(t);
    }
  }
  return out;
}

/**
 * Merge top-level `tools` with tools nested under `input[]` items of type `additional_tools`
 * (Codex / desktop clients often declare tools this way instead of the top-level field).
 */
export function collectResponsesToolsRaw(raw: Record<string, unknown>): unknown[] {
  const merged: unknown[] = [];
  if (Array.isArray(raw.tools)) {
    for (const t of raw.tools as unknown[]) {
      merged.push(t);
    }
  }
  if (Array.isArray(raw.input)) {
    for (const item of raw.input as unknown[]) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const o = item as Record<string, unknown>;
      if (o.type === "additional_tools" && Array.isArray(o.tools)) {
        for (const t of o.tools as unknown[]) {
          merged.push(t);
        }
      }
    }
  }
  return merged;
}

function asRecord(val: unknown): Record<string, unknown> | undefined {
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    return undefined;
  }
  return val as Record<string, unknown>;
}

/**
 * Pull echo fields from parsed OpenAI Responses request JSON (`raw`).
 */
export function extractResponsesEcho(raw: Record<string, unknown>): ResponsesRequestEcho {
  const tools = extractFunctionToolsForEcho(collectResponsesToolsRaw(raw));
  const parallel =
    typeof raw.parallel_tool_calls === "boolean" ? raw.parallel_tool_calls : undefined;
  const store = typeof raw.store === "boolean" ? raw.store : undefined;
  const truncation = typeof raw.truncation === "string" ? raw.truncation : undefined;
  const previous =
    typeof raw.previous_response_id === "string"
      ? raw.previous_response_id
      : raw.previous_response_id === null
        ? null
        : undefined;
  const user = typeof raw.user === "string" ? raw.user : raw.user === null ? null : undefined;
  const instructions =
    typeof raw.instructions === "string"
      ? raw.instructions
      : raw.instructions === null
        ? null
        : undefined;

  let reasoning: ResponsesRequestEcho["reasoning"];
  const rRaw = raw.reasoning;
  const rec = asRecord(rRaw);
  if (rec) {
    reasoning = {
      effort: rec.effort as string | null | undefined,
      summary: rec.summary as string | null | undefined,
    };
  }

  let textFmt: ResponsesRequestEcho["text"];
  const txt = raw.text;
  const textRec = asRecord(txt);
  if (textRec) {
    textFmt = { format: textRec.format };
  }

  let meta: ResponsesRequestEcho["metadata"];
  const m = raw.metadata;
  if (m && typeof m === "object" && !Array.isArray(m)) {
    meta = { ...(m as Record<string, unknown>) };
  }

  let tool_choice: unknown;
  if (raw.tool_choice !== undefined) {
    tool_choice = raw.tool_choice;
  }

  const toolNameAliases = buildResponsesToolNameAliasMap(collectResponsesToolsRaw(raw));
  const echo: ResponsesRequestEcho = {
    tools,
    ...(tool_choice !== undefined ? { tool_choice } : {}),
    ...(parallel !== undefined ? { parallel_tool_calls: parallel } : {}),
    ...(store !== undefined ? { store } : {}),
    ...(truncation !== undefined ? { truncation } : {}),
    ...(previous !== undefined ? { previous_response_id: previous } : {}),
    ...(user !== undefined ? { user } : {}),
    ...(instructions !== undefined ? { instructions } : {}),
    ...(reasoning ? { reasoning } : {}),
    ...(textFmt ? { text: textFmt } : {}),
    ...(meta !== undefined ? { metadata: meta } : {}),
    ...(Object.keys(toolNameAliases).length > 0 ? { toolNameAliases } : {}),
  };
  return echo;
}

/**
 * Merge echo into `response.created` / `response.in_progress` / `response.completed` shells (defaults when absent).
 */
export function mergedResponseShellEcho(echo?: ResponsesRequestEcho): Record<string, unknown> {
  return {
    parallel_tool_calls: echo?.parallel_tool_calls ?? true,
    previous_response_id:
      echo?.previous_response_id !== undefined ? echo.previous_response_id : null,
    reasoning: echo?.reasoning ?? { effort: null, summary: null },
    store: echo?.store ?? true,
    text: echo?.text ?? { format: { type: "text" } },
    tool_choice: echo?.tool_choice !== undefined ? echo.tool_choice : "auto",
    tools: echo?.tools ?? [],
    truncation: echo?.truncation ?? "disabled",
    user: echo?.user !== undefined ? echo.user : null,
    metadata: echo?.metadata !== undefined ? { ...echo.metadata } : {},
    instructions: echo?.instructions !== undefined ? echo.instructions : null,
  };
}

export interface ResponsesToChatResult {
  request: OpenAIMessageRequest;
  newPath: string;
}

export interface ResponsesToChatOptions {
  /** Kept for callers; hosted-tool shaping runs in `BodyProcessor` via `normalizeToolsForProvider`. */
  providerBaseUrl?: string;
  /** Manual platform rule and Azure compat, carried with the provider address. */
  platformMatch?: import("../platform-transforms").PlatformMatchOptions;
}

/**
 * True if body looks like a Responses "create" request (not Chat Completions `messages`).
 */
export function isOpenAIResponsesRequest(data: Record<string, unknown>): boolean {
  if (isOpenAIChatCompletionsRequest(data)) {
    return false;
  }
  return (
    typeof data.input === "string" ||
    Array.isArray(data.input) ||
    (data.instructions !== undefined && !Array.isArray(data.messages))
  );
}

/**
 * Map POST /v1/responses body to Chat Completions body; target path from provider (default /chat/completions).
 */
export function convertResponsesRequestToChatCompletions(
  raw: Record<string, unknown>,
  _originalPath: string,
  _options?: ResponsesToChatOptions
): ResponsesToChatResult {
  const messages: OpenAIMessage[] = [];
  const instructions = raw.instructions;
  if (typeof instructions === "string" && instructions.trim() !== "") {
    messages.push({ role: "system", content: instructions });
  } else if (Array.isArray(instructions)) {
    for (const item of instructions) {
      if (item && typeof item === "object" && "type" in item) {
        const t = (item as { type?: string }).type;
        if (t === "message" && "content" in item) {
          const role = (item as { role?: string }).role;
          const content = mapEasyMessageContentToText((item as { content?: unknown }).content);
          if (content !== undefined && (role === "system" || role === "developer")) {
            messages.push({ role: "system", content });
          }
        }
      }
    }
  }

  const collectedTools = collectResponsesToolsRaw(raw);
  const toolNameAliases = buildResponsesToolNameAliasMap(collectedTools);

  const input = raw.input;
  if (typeof input === "string") {
    if (input.length > 0) {
      messages.push({ role: "user", content: input });
    }
  } else if (Array.isArray(input)) {
    appendInputItemsToMessages(input, messages, toolNameAliases);
  }

  if (messages.length === 0 && typeof raw.model === "string") {
    messages.push({ role: "user", content: "" });
  }

  const model = typeof raw.model === "string" ? raw.model : "";
  const out: OpenAIMessageRequest = {
    model,
    messages,
  };

  if (typeof raw.temperature === "number") {
    out.temperature = raw.temperature;
  }
  if (typeof raw.top_p === "number") {
    out.top_p = raw.top_p;
  }
  if (typeof raw.stream === "boolean") {
    out.stream = raw.stream;
  }
  if (typeof raw.max_output_tokens === "number") {
    assignOpenAiChatMaxOutput(out, raw.max_output_tokens);
  } else if (typeof raw.max_tokens === "number") {
    assignOpenAiChatMaxOutput(out, raw.max_tokens);
  }

  const reasoning = raw.reasoning;
  if (reasoning && typeof reasoning === "object") {
    const r = reasoning as { effort?: string; summary?: string };
    if (typeof r.effort === "string") {
      out.reasoning_effort = r.effort;
    }
  }

  const tools = mapResponsesTools(collectedTools, toolNameAliases);
  if (tools.length) {
    out.tools = tools;
    if (typeof raw.parallel_tool_calls === "boolean") {
      out.parallel_tool_calls = raw.parallel_tool_calls;
    }
  }
  const mappedChoice = mapResponsesToolChoice(raw.tool_choice, toolNameAliases);
  if (mappedChoice !== undefined) {
    out.tool_choice = mappedChoice;
  }

  return {
    request: out,
    newPath: "/chat/completions",
  };
}

function mapResponsesToolChoice(
  tc: unknown,
  aliases?: ResponsesToolNameAliasMap
): OpenAIToolChoice | undefined {
  if (tc === undefined || tc === null) {
    return undefined;
  }
  if (tc === "none" || tc === "auto") {
    return tc;
  }
  if (tc === "required") {
    return "required";
  }
  if (typeof tc === "object" && tc !== null && "type" in tc) {
    const choice = tc as {
      type?: string;
      name?: string;
      namespace?: string;
      function?: { name?: string; namespace?: string };
    };
    const t = choice.type;
    if (t === "function") {
      const n = choice.function?.name ?? choice.name;
      const ns = choice.namespace ?? choice.function?.namespace;
      if (n) {
        return {
          type: "function",
          function: { name: aliasForNamespacedTool(aliases, ns, n) },
        };
      }
    } else if (typeof t === "string" && t.length > 0) {
      return { type: t };
    }
  }
  return undefined;
}

function mapFunctionToolEntry(o: Record<string, unknown>, nameOverride?: string): OpenAITool {
  return {
    type: "function",
    function: {
      name: nameOverride ?? (typeof o.name === "string" ? o.name : ""),
      description: typeof o.description === "string" ? o.description : undefined,
      parameters: (o.parameters as Record<string, unknown>) ?? {
        type: "object",
        properties: {},
      },
    },
  };
}

function namespacedChatName(
  namespace: string,
  innerName: string,
  aliases: ResponsesToolNameAliasMap
): string {
  if (!namespace) {
    return innerName;
  }
  return aliasForNamespacedTool(aliases, namespace, innerName);
}

function mapResponsesTools(tools: unknown, aliases: ResponsesToolNameAliasMap): OpenAITool[] {
  if (!Array.isArray(tools)) {
    return [];
  }
  const out: OpenAITool[] = [];
  for (const t of tools) {
    if (!t || typeof t !== "object") {
      continue;
    }
    const o = t as Record<string, unknown>;
    const typ = o.type;
    if (typ === "function") {
      out.push(mapFunctionToolEntry(o));
    } else if (typ === "custom") {
      // Chat Completions has no `custom` tools — always shim to string-arg function.
      out.push(customToFunctionShim(o) as OpenAITool);
    } else if (typ === "namespace" && Array.isArray(o.tools)) {
      const namespace = typeof o.name === "string" ? o.name : "";
      for (const inner of o.tools as unknown[]) {
        if (!inner || typeof inner !== "object") {
          continue;
        }
        const inn = inner as Record<string, unknown>;
        const it = inn.type;
        const innerName = typeof inn.name === "string" ? inn.name : "";
        const chatName = namespacedChatName(namespace, innerName, aliases);
        if (it === "function") {
          out.push(mapFunctionToolEntry(inn, chatName));
        } else if (it === "custom") {
          const shimmed = customToFunctionShim(inn) as OpenAITool;
          if (shimmed && typeof shimmed === "object" && "function" in shimmed && shimmed.function) {
            out.push({
              ...shimmed,
              function: { ...shimmed.function, name: chatName },
            });
          } else {
            out.push(shimmed);
          }
        } else if (typeof it === "string") {
          out.push(inn as OpenAITool);
        }
      }
    } else if (typeof typ === "string") {
      out.push(o as OpenAITool);
    }
  }
  return out;
}

function mapEasyMessageContentToText(content: unknown): string | undefined {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return undefined;
  }
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") {
      continue;
    }
    const b = block as { type?: string; text?: string };
    if (
      (b.type === "input_text" || b.type === "output_text" || b.type === "text") &&
      typeof b.text === "string"
    ) {
      parts.push(b.text);
    }
  }
  if (parts.length) {
    return parts.join("\n");
  }
  return undefined;
}

/**
 * Map Responses message content to Chat Completions content (string or multimodal parts).
 * Preserves `input_image` as `image_url` so vision requests survive Responses→Chat.
 */
function mapEasyMessageContent(content: unknown): string | OpenAIContent[] | undefined {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return undefined;
  }

  const parts: OpenAIContent[] = [];
  let hasImage = false;
  for (const block of content) {
    if (!block || typeof block !== "object") {
      continue;
    }
    const b = block as {
      type?: string;
      text?: string;
      image_url?: string | { url?: string };
    };
    if (
      (b.type === "input_text" || b.type === "output_text" || b.type === "text") &&
      typeof b.text === "string"
    ) {
      parts.push({ type: "text", text: b.text });
      continue;
    }
    if (b.type === "input_image") {
      let url: string | undefined;
      if (typeof b.image_url === "string") {
        url = b.image_url;
      } else if (
        b.image_url &&
        typeof b.image_url === "object" &&
        typeof b.image_url.url === "string"
      ) {
        url = b.image_url.url;
      }
      if (url) {
        hasImage = true;
        parts.push({ type: "image_url", image_url: { url } });
      }
    }
  }

  if (parts.length === 0) {
    return undefined;
  }
  if (!hasImage && parts.every(p => p.type === "text")) {
    return parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text")
      .map(p => p.text)
      .join("\n");
  }
  return parts;
}

function messageContentIsEmpty(content: string | OpenAIContent[]): boolean {
  if (typeof content === "string") {
    return content.length === 0;
  }
  return content.length === 0;
}

/**
 * Map Responses `input` array into Chat `messages` (subset of item types).
 */
function appendInputItemsToMessages(
  items: unknown[],
  messages: OpenAIMessage[],
  aliases: ResponsesToolNameAliasMap
): void {
  for (const item of items) {
    if (item === null || item === undefined) {
      continue;
    }
    if (typeof item === "string") {
      if (item.length) {
        messages.push({ role: "user", content: item });
      }
      continue;
    }
    if (typeof item !== "object") {
      continue;
    }
    const o = item as Record<string, unknown>;
    const typ = o.type;

    // Codex embeds tool defs in input; collected via collectResponsesToolsRaw — never as messages.
    if (typ === "additional_tools") {
      continue;
    }

    if (typ === "message" || o.role !== undefined) {
      const role = o.role;
      const r = typeof role === "string" ? role : "user";
      if (r === "user" || r === "system" || r === "developer" || r === "assistant") {
        const mapped =
          mapEasyMessageContent(o.content) ?? (typeof o.content === "string" ? o.content : "");
        // Chat Completions gateways (Azure and many routers) reject `developer`.
        const oaiRole: OpenAIMessage["role"] =
          r === "developer" || r === "system" ? "system" : r === "assistant" ? "assistant" : "user";
        // Skip empty assistant/system placeholders (e.g. unmapped content types).
        if (messageContentIsEmpty(mapped) && oaiRole !== "user") {
          continue;
        }
        messages.push({ role: oaiRole, content: mapped });
      }
      continue;
    }

    if (typ === "function_call") {
      const rawName = String((o as { name?: string }).name ?? "");
      const ns = typeof o.namespace === "string" ? o.namespace : undefined;
      const name = aliasForNamespacedTool(aliases, ns, rawName);
      const rawArgStr =
        typeof o.arguments === "string" ? o.arguments : JSON.stringify(o.arguments ?? {});
      const argStr = normalizeOpenAiToolCallArgumentsString(rawArgStr);
      const rawId = o as { call_id?: unknown; id?: unknown };
      const callId =
        typeof rawId.call_id === "string"
          ? rawId.call_id
          : typeof rawId.id === "string"
            ? rawId.id
            : "";
      const toolCall = {
        id: callId || `call_${name}`,
        type: "function" as const,
        function: { name, arguments: argStr },
      };
      const prev = messages[messages.length - 1];
      if (prev?.role === "assistant" && Array.isArray(prev.tool_calls)) {
        prev.tool_calls.push(toolCall);
      } else {
        messages.push({
          role: "assistant",
          content: "",
          tool_calls: [toolCall],
        });
      }
      continue;
    }

    if (typ === "function_call_output") {
      const callId = String((o as { call_id?: string }).call_id ?? "");
      let out: string;
      if (typeof o.output === "string") {
        out = o.output;
      } else {
        out = JSON.stringify(o.output ?? "");
      }
      messages.push({
        role: "tool",
        content: out,
        tool_call_id: callId,
      });
      continue;
    }

    if (typ === "reasoning" && o.summary !== undefined) {
      // skip serializing full reasoning; optional user-visible summary only in follow-ups
    }
  }
}
