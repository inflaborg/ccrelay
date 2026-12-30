/**
 * Azure OpenAI Chat Completions: strip / rewrite fields the upstream rejects when
 * relaying from Responses, Anthropic, or Codex-shaped conversion.
 */

import { azureGrokChatSanitize } from "../grok/request-sanitize";

function stripCacheControlFromContent(content: unknown): unknown {
  if (content === null || typeof content === "string" || !Array.isArray(content)) {
    return content;
  }
  return content.map((part: unknown): unknown => {
    if (part && typeof part === "object" && "cache_control" in part) {
      const next = { ...(part as Record<string, unknown>) };
      delete next.cache_control;
      return next;
    }
    return part;
  });
}

function sanitizeMessageRecord(msg: Record<string, unknown>): void {
  // Azure Chat Completions OpenAPI enum: system | user | assistant | tool.
  if (msg.role === "developer") {
    msg.role = "system";
  }

  delete msg.thinking;
  msg.content = stripCacheControlFromContent(msg.content);

  const toolCalls = msg.tool_calls;
  if (!Array.isArray(toolCalls) || toolCalls.length === 0) {
    return;
  }
  for (const tc of toolCalls) {
    if (tc && typeof tc === "object") {
      delete (tc as Record<string, unknown>).extra_content;
    }
  }
}

/**
 * Strip legacy nested `reasoning`, message `thinking`, `cache_control` on content parts,
 * and `extra_content` on tool_calls. Map `developer` → `system`. Top-level
 * `reasoning_effort` (Chat Completions wire) is kept.
 */
export function azureChatSanitize(data: Record<string, unknown>): void {
  delete data.reasoning;

  const messages = data.messages;
  if (Array.isArray(messages)) {
    for (const msg of messages) {
      if (msg && typeof msg === "object") {
        sanitizeMessageRecord(msg as Record<string, unknown>);
      }
    }
  }

  azureGrokChatSanitize(data);
}
