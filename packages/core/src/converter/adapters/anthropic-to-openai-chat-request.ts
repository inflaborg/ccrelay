/**
 * Anthropic API format to OpenAI API format converter
 * Converts Anthropic Messages API requests to OpenAI Chat Completions format
 *
 * Key design: Stateless conversion, no external storage required.
 * Tool_use IDs are preserved directly without mapping.
 */

/* eslint-disable @typescript-eslint/naming-convention */
// External API fields use snake_case (max_tokens, tool_choice, etc.)

import {
  type MessageParam,
  type ContentBlockParam,
  type AnthropicServerToolDef,
  isServerToolResultBlock,
} from "../../types";
import { resolveClientEffort } from "../model-meta/effort";
import { assignOpenAiChatMaxOutput } from "../rules/openai-chat-model-rules";
import { mapAnthropicWirePathToOpenAiUpstream } from "../paths";
import {
  anthropicServerToolDefToOpenAIHosted,
  hostedChatTypeForToolChoiceName,
} from "../tool-schema-conversion";

/**
 * Claude Code mid-conversation system/developer reminder (Messages API beta).
 * Not part of the official `MessageParam` user/assistant union.
 */
export interface AnthropicInlineSystemMessage {
  role: "system" | "developer";
  content: string | AnthropicSystemBlock[];
}

/**
 * Anthropic Messages API request format
 */
export interface AnthropicMessageRequest {
  model: string;
  max_tokens: number;
  messages: Array<MessageParam | AnthropicInlineSystemMessage>;
  system?: string | AnthropicSystemBlock[];
  temperature?: number;
  top_p?: number;
  stream?: boolean;
  tools?: (AnthropicTool | AnthropicServerToolDef)[];
  tool_choice?: AnthropicToolChoice;
  stop_sequences?: string[];
  thinking?: {
    type: string;
    budget_tokens?: number;
    display?: string;
  };
  output_config?: {
    effort?: string;
    format?: Record<string, unknown>;
  };
}

/**
 * Anthropic system block (array form)
 */
export interface AnthropicSystemBlock {
  type: "text";
  text: string;
  cache_control?: { type: string; ttl?: string };
}

/**
 * Anthropic tool definition
 */
export interface AnthropicTool {
  name: string;
  description?: string;
  input_schema: Record<string, unknown>;
}

/**
 * Anthropic tool choice (Messages API: object form only)
 */
export type AnthropicToolChoice =
  | { type: "auto"; disable_parallel_tool_use?: boolean }
  | { type: "any"; disable_parallel_tool_use?: boolean }
  | { type: "none" }
  | { type: "tool"; name: string; disable_parallel_tool_use?: boolean };

/**
 * OpenAI Chat Completions API request format
 */
export interface OpenAIMessageRequest {
  model: string;
  max_tokens?: number;
  max_completion_tokens?: number;
  messages: OpenAIMessage[];
  temperature?: number;
  top_p?: number;
  stream?: boolean;
  tools?: OpenAITool[];
  tool_choice?: OpenAIToolChoice;
  stop?: string | string[];
  parallel_tool_calls?: boolean;
  /** Chat Completions wire: top-level string (OpenAI / Azure / Gemini compat). */
  reasoning_effort?: string;
}

/**
 * OpenAI message format
 */
export interface OpenAIMessage {
  role: "system" | "user" | "assistant" | "tool" | "developer";
  content: string | OpenAIContent[];
  /** Non-standard (DeepSeek/MiMo); carries reasoning text in multi-turn tool-call flows */
  reasoning_content?: string;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
  thinking?: {
    content?: string;
    signature?: string;
  };
}

/**
 * OpenAI content block
 */
export type OpenAIContent = OpenAITextContent | OpenAIImageContent;

/**
 * OpenAI text content
 */
export interface OpenAITextContent {
  type: "text";
  text: string;
}

/**
 * OpenAI image content
 */
export interface OpenAIImageContent {
  type: "image_url";
  image_url: {
    url: string;
    detail?: string;
  };
  media_type?: string;
}

/**
 * OpenAI Chat Completions `tools[]` entry — function tool or hosted/server tool (web_search, etc.).
 */
export interface OpenAIFunctionTool {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters: Record<string, unknown>;
    strict?: boolean;
  };
}

/**
 * Non-function tool on OpenAI Chat / Responses wire (`type` other than `function`).
 */
export interface OpenAIHostedTool {
  type: string;
  [key: string]: unknown;
}

export type OpenAITool = OpenAIFunctionTool | OpenAIHostedTool;

export function isOpenAIFunctionTool(t: OpenAITool): t is OpenAIFunctionTool {
  return t.type === "function";
}

/**
 * OpenAI tool choice
 */
export type OpenAIFunctionToolChoice = { type: "function"; function: { name: string } };

/** Hosted tool_choice, e.g. `{ type: "web_search" }`. */
export type OpenAIHostedToolChoice = { type: string };

export type OpenAIToolChoice =
  | "auto"
  | "none"
  | "required"
  | OpenAIFunctionToolChoice
  | OpenAIHostedToolChoice;

export function isOpenAIFunctionToolChoice(tc: OpenAIToolChoice): tc is OpenAIFunctionToolChoice {
  if (typeof tc !== "object" || tc === null || tc.type !== "function") {
    return false;
  }
  const fn = (tc as OpenAIFunctionToolChoice).function;
  return typeof fn?.name === "string" && fn.name.length > 0;
}

/**
 * OpenAI tool call in assistant message
 */
export interface OpenAIToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

/**
 * Result of the conversion with metadata
 */
export interface ConversionResult {
  request: OpenAIMessageRequest;
  originalPath: string;
  newPath: string;
}

export interface ConvertRequestToOpenAIOptions {
  /** Upstream `baseUrl` — selects platform outbound transforms (`platform-transforms/rules`). */
  providerBaseUrl?: string;
  /** Manual platform rule and Azure compat. Omitted means automatic hostname matching. */
  platformMatch?: import("../platform-transforms").PlatformMatchOptions;
}

/**
 * Convert Anthropic API request to OpenAI API format
 *
 * Design: Stateless conversion, preserves IDs without external storage.
 * Message splitting:
 * - user messages with tool_result → split into separate tool messages
 * - assistant messages → join text, extract tool_calls & thinking
 * - top-level system → first Chat system message (string and array forms)
 * - inline messages[].system/developer → fold into the previous user/tool message
 *   (or a synthetic user if the previous role is assistant/system/none)
 */
export function convertRequestToOpenAI(
  anthropic: AnthropicMessageRequest,
  originalPath: string,
  options?: ConvertRequestToOpenAIOptions
): ConversionResult {
  const openai: OpenAIMessageRequest = {
    model: anthropic.model,
    messages: [],
  };

  const messages: OpenAIMessage[] = [];

  // Convert system message - handle both string and array forms
  if (anthropic.system) {
    if (typeof anthropic.system === "string") {
      messages.push({
        role: "system",
        content: anthropic.system,
      });
    } else if (Array.isArray(anthropic.system) && anthropic.system.length) {
      // Array form: [{type:"text", text:"...", cache_control?:...}, ...]
      const textParts = anthropic.system
        .filter(item => item.type === "text" && item.text)
        .map(item => ({
          type: "text" as const,
          text: item.text,
          cache_control: item.cache_control,
        }));
      messages.push({
        role: "system",
        content: textParts,
      });
    }
  }

  // Convert each message - a single Anthropic message may produce multiple OpenAI messages
  const requestMessages = anthropic.messages || [];
  for (const msg of requestMessages) {
    if (isInlineSystemMessage(msg)) {
      const text = extractInlineSystemText(msg.content);
      if (!text) {
        continue;
      }
      foldInlineSystemIntoMessages(messages, wrapSystemReminder(text));
      continue;
    }
    messages.push(...convertMessage(msg));
  }

  openai.messages = messages;

  // temperature
  if (anthropic.temperature !== undefined) {
    openai.temperature = anthropic.temperature;
  }

  // top_p
  if (anthropic.top_p !== undefined) {
    openai.top_p = anthropic.top_p;
  }

  // stream
  if (anthropic.stream !== undefined) {
    openai.stream = anthropic.stream;
  }

  // max output budget: max_tokens vs max_completion_tokens by model family
  if (anthropic.max_tokens) {
    assignOpenAiChatMaxOutput(openai, anthropic.max_tokens);
  }

  // tools — client `function` defs + hosted/server tools mapped to Chat-hosted `type`
  if (anthropic.tools && anthropic.tools.length > 0) {
    const convertedTools = convertTools(
      anthropic.tools,
      options?.providerBaseUrl ?? "",
      options?.platformMatch ?? {}
    );
    if (convertedTools.length > 0) {
      openai.tools = convertedTools;
    }
  }

  // tool_choice (when any converted tools exist)
  if (anthropic.tool_choice && openai.tools && openai.tools.length > 0) {
    openai.tool_choice = convertToolChoice(anthropic.tool_choice, openai.tools);
    if (anthropic.tool_choice.type !== "none" && anthropic.tool_choice.disable_parallel_tool_use) {
      openai.parallel_tool_calls = false;
    }
  }

  // stop_sequences -> stop
  if (anthropic.stop_sequences) {
    openai.stop = anthropic.stop_sequences;
  }

  // thinking + output_config.effort -> top-level `reasoning_effort` (Chat Completions wire shape).
  // Gemini: `geminiChatSanitize` may normalize the string per model rules.
  if (anthropic.thinking) {
    const t = anthropic.thinking.type?.toLowerCase() ?? "";
    if (t === "disabled") {
      // omit reasoning_effort — upstream has thinking turned off
    } else {
      const resolved = resolveClientEffort(anthropic.output_config?.effort);
      if (!resolved.specified) {
        openai.reasoning_effort =
          t === "adaptive" ? "high" : getThinkLevel(anthropic.thinking.budget_tokens);
      } else if (resolved.effort) {
        openai.reasoning_effort = resolved.effort;
      }
      // `auto` is specified but has no wire value: omit and keep the upstream default.
    }
  }

  const newPath = mapAnthropicWirePathToOpenAiUpstream(originalPath, "POST");

  return {
    request: openai,
    originalPath,
    newPath,
  };
}

/**
 * Convert thinking budget_tokens to effort level string for OpenAI-style reasoning.
 */
function getThinkLevel(budgetTokens?: number): string {
  if (!budgetTokens) {
    return "medium";
  }
  if (budgetTokens <= 1024) {
    return "low";
  }
  if (budgetTokens <= 4096) {
    return "medium";
  }
  // 4097–8192+ maps to "high" to avoid round-trip loss
  // (medium → 4096 would reduce budget; high → 16000 preserves or increases it)
  return "high";
}

function isInlineSystemMessage(
  msg: MessageParam | AnthropicInlineSystemMessage
): msg is AnthropicInlineSystemMessage {
  return msg.role === "system" || msg.role === "developer";
}

function extractInlineSystemText(content: AnthropicInlineSystemMessage["content"]): string {
  if (typeof content === "string") {
    return content.trim();
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .filter(item => item.type === "text" && item.text)
    .map(item => item.text)
    .join("\n")
    .trim();
}

function wrapSystemReminder(text: string): string {
  if (text.includes("<system-reminder>")) {
    return text;
  }
  return `<system-reminder>\n${text}\n</system-reminder>`;
}

function appendTextToOpenAIMessage(msg: OpenAIMessage, text: string): void {
  if (typeof msg.content === "string") {
    msg.content = msg.content ? `${msg.content}\n\n${text}` : text;
    return;
  }
  if (Array.isArray(msg.content)) {
    msg.content.push({ type: "text", text });
  }
}

/**
 * Fold a mid-conversation system reminder into the previous user/tool message.
 * Assistant, leading system, or empty history get a synthetic user message so
 * the reminder is not delayed and is not attributed to the model.
 */
function foldInlineSystemIntoMessages(messages: OpenAIMessage[], wrapped: string): void {
  const prev = messages[messages.length - 1];
  if (prev && (prev.role === "user" || prev.role === "tool")) {
    appendTextToOpenAIMessage(prev, wrapped);
    return;
  }
  messages.push({ role: "user", content: wrapped });
}

/**
 * Convert a single Anthropic message to one or more OpenAI messages.
 *
 * Key patterns:
 * - user message with tool_result blocks → each tool_result becomes a separate {role:"tool"} message
 * - user message with text/image blocks → single {role:"user"} message
 * - assistant message → joins text into string, extracts tool_calls, extracts thinking
 */
function convertMessage(msg: MessageParam): OpenAIMessage[] {
  const content = msg.content;

  // If content is a string, simple conversion
  if (typeof content === "string") {
    return [
      {
        role: msg.role,
        content,
      },
    ];
  }

  if (!Array.isArray(content) || content.length === 0) {
    return [
      {
        role: msg.role,
        content: "",
      },
    ];
  }

  // === USER MESSAGES ===
  if (msg.role === "user") {
    return convertUserMessage(content);
  }

  // === ASSISTANT MESSAGES ===
  return [convertAssistantMessage(content)];
}

/**
 * Convert user message content blocks to OpenAI messages.
 * Splits tool_result blocks into separate tool messages,
 * groups text/image blocks into a single user message.
 */
function convertUserMessage(content: ContentBlockParam[]): OpenAIMessage[] {
  const messages: OpenAIMessage[] = [];

  // 1. Extract client-only tool_result blocks → separate tool messages
  const toolResultBlocks = content.filter(c => c.type === "tool_result");
  if (toolResultBlocks.length) {
    for (const tool of toolResultBlocks) {
      const block = tool as Extract<ContentBlockParam, { type: "tool_result" }>;
      const toolMessage: OpenAIMessage = {
        role: "tool",
        content: typeof block.content === "string" ? block.content : JSON.stringify(block.content),
        tool_call_id: block.tool_use_id,
      };
      messages.push(toolMessage);
    }
  }

  // 2. Extract text and image blocks, plus opaque server-tool snapshots → single user message
  const serverToolBlocks = content.filter(
    c => c.type === "server_tool_use" || isServerToolResultBlock(c)
  );

  // Reference: passes through original part object (including cache_control)
  const textAndMediaParts = content.filter(
    c =>
      (c.type === "text" && (c as Extract<ContentBlockParam, { type: "text" }>).text) ||
      c.type === "image"
  );

  const opaqueServerTextParts: OpenAITextContent[] = serverToolBlocks.map(block => {
    if (block.type === "server_tool_use") {
      return {
        type: "text" as const,
        text: JSON.stringify(block),
      };
    }
    const sr = block as unknown as Record<string, unknown>;
    return {
      type: "text" as const,
      text: JSON.stringify({
        type: sr.type,
        tool_use_id: sr.tool_use_id,
        content: sr.content,
      }),
    };
  });

  if (textAndMediaParts.length || opaqueServerTextParts.length) {
    const combinedParts: OpenAIContent[] = [
      ...textAndMediaParts.map((part): OpenAIContent => {
        if (part.type === "image") {
          const imgBlock = part as Extract<ContentBlockParam, { type: "image" }>;
          const imageUrl = convertImageSource(imgBlock.source);
          // Only include media_type if both data and media_type are present (valid image)
          const hasValidImage =
            imgBlock.source.type === "base64" && imgBlock.source.data && imgBlock.source.media_type;
          const imageContent: OpenAIImageContent = {
            type: "image_url" as const,
            image_url: {
              url: imageUrl,
            },
          };
          if (hasValidImage && imgBlock.source.media_type) {
            imageContent.media_type = imgBlock.source.media_type;
          }
          return imageContent;
        }
        // Pass through original text part (including cache_control if present)
        // Reference: returns the raw part object
        return part as unknown as OpenAIContent;
      }),
      ...opaqueServerTextParts,
    ];
    messages.push({
      role: "user",
      content: combinedParts,
    });
  }

  return messages;
}

/**
 * Convert assistant message content blocks to a single OpenAI message.
 * - Joins text blocks into a single string for content
 * - Extracts tool_use blocks into tool_calls
 * - When extended-thinking signatures are present, emits `message.thinking` for upstream transforms
 *   (e.g. Gemini request sanitization moves signatures onto tool calls).
 */
function convertAssistantMessage(content: ContentBlockParam[]): OpenAIMessage {
  const assistantMessage: OpenAIMessage = {
    role: "assistant",
    content: "",
  };

  // Extract thinking blocks (may be multiple; merge content, use last non-empty signature)
  let thoughtSignature: string | undefined;
  let combinedThinkingContent: string | undefined;
  const thinkingParts = content.filter(c => c.type === "thinking") as Extract<
    ContentBlockParam,
    { type: "thinking" }
  >[];
  if (thinkingParts.length > 0) {
    combinedThinkingContent = thinkingParts.map(t => t.thinking).join("\n\n");
    // Use the last non-empty signature
    for (let i = thinkingParts.length - 1; i >= 0; i--) {
      if (thinkingParts[i].signature) {
        thoughtSignature = thinkingParts[i].signature;
        break;
      }
    }
  }

  // Extract text blocks → join into single string
  const textParts = content.filter(
    (c): c is Extract<ContentBlockParam, { type: "text" }> =>
      c.type === "text" && "text" in c && typeof c.text === "string"
  );
  const serverOpaqueLines: string[] = [];
  for (const c of content) {
    if (c.type === "server_tool_use") {
      serverOpaqueLines.push(JSON.stringify(c));
      continue;
    }
    if (isServerToolResultBlock(c)) {
      const sr = c as unknown as Record<string, unknown>;
      serverOpaqueLines.push(
        JSON.stringify({
          type: sr.type,
          tool_use_id: sr.tool_use_id,
          content: sr.content,
        })
      );
    }
  }

  const mainTextParts = [...textParts.map(t => t.text), ...serverOpaqueLines];
  if (mainTextParts.length) {
    assistantMessage.content = mainTextParts.join("\n");
  }

  // Extract tool_use blocks → tool_calls
  const toolCallParts = content.filter(
    (c): c is Extract<ContentBlockParam, { type: "tool_use" }> =>
      c.type === "tool_use" && "id" in c && typeof c.id === "string"
  );
  if (toolCallParts.length) {
    assistantMessage.tool_calls = toolCallParts.map(tool => {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- Type narrowing after filter
      const block = tool as Extract<ContentBlockParam, { type: "tool_use" }>;
      return {
        id: block.id,
        type: "function" as const,
        function: {
          name: block.name,
          arguments: JSON.stringify(block.input || {}),
        },
      };
    });
  }

  if (thoughtSignature && thinkingParts.length > 0) {
    assistantMessage.thinking = {
      content: combinedThinkingContent ?? "",
      signature: thoughtSignature,
    };
  }

  // reasoning_content: DeepSeek/MiMo require this field on assistant messages in multi-turn
  // tool-call flows. Set it whenever thinking content exists, regardless of signature.
  if (combinedThinkingContent) {
    assistantMessage.reasoning_content = combinedThinkingContent;
  }

  return assistantMessage;
}

/**
 * Convert image source from Anthropic to OpenAI format
 */
function convertImageSource(source: {
  type: string;
  media_type?: string;
  data?: string;
  url?: string;
}): string {
  if (source.type === "base64") {
    if (!source.media_type || !source.data) {
      return "";
    }
    return `data:${source.media_type};base64,${source.data}`;
  }
  if (source.type === "url") {
    return source.url ?? "";
  }
  return "";
}

/**
 * Server-side tool defs use `type` (e.g. web_search_20250305); client tools use `custom` or omit.
 */
function isAnthropicServerToolDefinition(tool: unknown): tool is AnthropicServerToolDef {
  if (!tool || typeof tool !== "object") {
    return false;
  }
  const t = tool as Record<string, unknown>;
  return typeof t.type === "string" && t.type !== "custom";
}

/**
 * Convert tools from Anthropic to OpenAI Chat format (client `function` tools + hosted/server tools).
 */
function convertTools(
  tools: (AnthropicTool | AnthropicServerToolDef)[],
  providerBaseUrl: string,
  platformMatch: import("../platform-transforms").PlatformMatchOptions
): OpenAITool[] {
  const out: OpenAITool[] = [];
  for (const tool of tools) {
    if (isAnthropicServerToolDefinition(tool)) {
      out.push(
        anthropicServerToolDefToOpenAIHosted(
          tool,
          providerBaseUrl,
          platformMatch
        ) as OpenAIHostedTool
      );
      continue;
    }
    out.push({
      type: "function",
      function: {
        name: tool.name,
        description:
          "description" in tool && typeof tool.description === "string" ? tool.description : "",
        parameters:
          "input_schema" in tool && tool.input_schema && typeof tool.input_schema === "object"
            ? tool.input_schema
            : { type: "object", properties: {} },
      },
    });
  }
  return out;
}

/**
 * Convert tool_choice from Anthropic to OpenAI format.
 * Hosted tools (`web_search`, `code_interpreter`, …) must not be emitted as `function`.
 */
function convertToolChoice(choice: AnthropicToolChoice, tools: OpenAITool[]): OpenAIToolChoice {
  if (choice.type === "tool" && choice.name) {
    const hostedType = hostedChatTypeForToolChoiceName(choice.name, tools);
    if (hostedType) {
      return { type: hostedType };
    }
    return {
      type: "function",
      function: {
        name: choice.name,
      },
    };
  }
  if (choice.type === "any") {
    return "required";
  }
  if (choice.type === "auto") {
    return "auto";
  }
  if (choice.type === "none") {
    return "none";
  }
  return "auto";
}
