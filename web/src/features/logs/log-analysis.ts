import { logEvents } from "@ccrelay/shared/logEvents";
import { analyzeLogRequest } from "./requestAnalysis";
import { isSseLogBody, reconstructMessageFromSseLogBody } from "./reconstructAnthropicSseMessage";
import { reconstructOpenAIChatFromSseLogBody } from "./reconstructOpenAIChatSseMessage";
import { reconstructOpenAIResponsesFromSseLogBody } from "./reconstructOpenAIResponsesSseMessage";

/** Pretty-print JSON when possible; leave SSE and invalid JSON unchanged. */
export function formatJson(str: string): string {
  if (!str) return str;

  const trimmed = str.trim();

  if (isSseLogBody(trimmed)) {
    return str;
  }

  try {
    const parsed = JSON.parse(trimmed);
    return JSON.stringify(parsed, null, 2);
  } catch {
    return str;
  }
}

export function parseRequestMarkdownAnalysis(str: string): string {
  return str ? analyzeLogRequest(str).markdown : "";
}

export function parseToolsMarkdown(requestBody: string | undefined): string | null {
  return analyzeLogRequest(requestBody).tools;
}

/** Pretty-printed merged message (SSE) or full JSON body (non-SSE). Empty when not reconstructable. */
export function reconstructResponseStructuredJson(responseBody: string): string {
  const trimmed = responseBody.trim();
  if (!trimmed) return "";
  if (!isSseLogBody(trimmed)) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      // Some gateways send newline-delimited chunks without SSE field names.
    }
  }
  const events = Array.from(logEvents(trimmed));
  for (const reconstruct of [
    reconstructMessageFromSseLogBody,
    reconstructOpenAIResponsesFromSseLogBody,
    reconstructOpenAIChatFromSseLogBody,
  ]) {
    const result = reconstruct(events);
    if (result.ok) return JSON.stringify(result.message, null, 2);
  }
  // A complete JSON response may arrive in one data frame, e.g. native Gemini.
  if (events.length === 1) return JSON.stringify(events[0], null, 2);
  return "";
}

export function renderResponseAnalysisMarkdown(responseBody: string | undefined): string {
  if (!responseBody) {
    return "*No parseable content found.*";
  }
  const structured = reconstructResponseStructuredJson(responseBody);
  if (!structured) {
    return "*No parseable content found.*";
  }
  return `\`\`\`json\n${structured}\n\`\`\``;
}

/** Pretty-print a stored header JSON string; empty object when missing/invalid. */
export function formatHeadersJson(headersJson: string | undefined): string {
  if (!headersJson) {
    return "{}";
  }
  try {
    return JSON.stringify(JSON.parse(headersJson), null, 2);
  } catch {
    return headersJson;
  }
}
