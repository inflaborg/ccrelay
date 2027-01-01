import { asLogObject, logEvents, type LogObject } from "../shared/logEvents";
import {
  mergeEvent,
  normalizedUsage,
  type Snapshot,
  type LogTokenUsage,
} from "../shared/tokenUsage";
export type { LogTokenUsage } from "../shared/tokenUsage";

function* responseEvents(body: string): Generator<LogObject> {
  const text = body.trim();
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      const json: unknown = JSON.parse(text);
      for (const item of Array.isArray(json) ? json : [json]) {
        const event = asLogObject(item);
        if (event) {
          yield event;
        }
      }
      return;
    } catch {
      // May be newline-delimited JSON instead of a single response.
    }
  }
  yield* logEvents(text);
}

export function extractTokenUsage(body?: string): LogTokenUsage {
  if (!body || !body.includes("usage")) {
    return {};
  }
  const s: Snapshot = {};
  for (const event of responseEvents(body)) {
    mergeEvent(s, event);
  }
  return normalizedUsage(s);
}

/** Conversions may omit individual counters or emit zero placeholders. */
export function resolveLogTokenUsage(converted?: string, original?: string): LogTokenUsage {
  const usage = extractTokenUsage(converted);
  if (
    original &&
    original !== converted &&
    (!usage.inputTokens || !usage.outputTokens || !usage.cacheTokens)
  ) {
    const upstream = extractTokenUsage(original);
    for (const key of ["inputTokens", "outputTokens", "cacheTokens"] as const) {
      if (!usage[key] && upstream[key] !== undefined) {
        usage[key] = upstream[key];
      }
    }
  }
  return usage;
}
