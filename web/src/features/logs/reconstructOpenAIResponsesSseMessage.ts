import { asLogObject, logEvents, type LogObject } from "@ccrelay/shared/logEvents";

/**
 * Reconstruct an OpenAI Responses API `response` object from an SSE log body
 * (`event: response.*` + `data:` JSON). Prefers the final `response.completed` payload;
 * falls back to merging `response.output_item.done` events with the `response.created` shell.
 */

export type ReconstructOpenAIResponsesResult =
  | { ok: true; message: Record<string, unknown> }
  | { ok: false; reason: string };

function isResponseEvent(data: LogObject): boolean {
  return (
    (typeof data.type === "string" && data.type.startsWith("response.")) ||
    data.object === "response" ||
    asLogObject(data.response)?.object === "response"
  );
}

export function isOpenAIResponsesSseBody(body: string): boolean {
  return Array.from(logEvents(body)).some(isResponseEvent);
}

export function reconstructOpenAIResponsesFromSseLogBody(
  body: string | LogObject[]
): ReconstructOpenAIResponsesResult {
  if (typeof body === "string" && !body.trim()) {
    return { ok: false, reason: "empty" };
  }
  const events = typeof body === "string" ? Array.from(logEvents(body)) : body;
  if (!events.some(isResponseEvent)) {
    return { ok: false, reason: "not_openai_responses_sse" };
  }

  for (const data of events) {
    const response = asLogObject(data.response) ?? data;
    if (
      data.type === "response.completed" ||
      data.type === "response.incomplete" ||
      data.type === "response.failed" ||
      (response.object === "response" &&
        (response.status === "completed" || response.status === "incomplete"))
    ) {
      return { ok: true, message: response };
    }
  }

  let shell: Record<string, unknown> | null = null;
  const outputByIndex: Record<number, unknown> = {};

  for (const data of events) {
    if (data.type === "response.created" && data.response && typeof data.response === "object") {
      shell = structuredClone(data.response) as Record<string, unknown>;
    }
    if (data.type === "response.output_item.done") {
      const index = data.output_index;
      if (typeof index === "number" && data.item !== undefined) {
        outputByIndex[index] = data.item;
      }
    }
  }

  if (!shell) {
    return { ok: false, reason: "no_response_shell" };
  }

  const indices = Object.keys(outputByIndex)
    .map(Number)
    .sort((a, b) => a - b);
  if (indices.length === 0) {
    return { ok: false, reason: "no_output_items" };
  }

  shell.output = indices.map(i => outputByIndex[i]);
  return { ok: true, message: shell };
}
