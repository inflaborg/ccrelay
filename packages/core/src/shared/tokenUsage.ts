import { asLogObject, type LogObject } from "./logEvents";

export interface LogTokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  cacheTokens?: number;
}

/** Prefer a real counter to a compatibility alias filled with zero. Keep explicit zeros. */
function count(...values: unknown[]): number | undefined {
  let zero: number | undefined;
  for (const value of values) {
    const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) {
      continue;
    }
    if (n > 0) {
      return n;
    }
    zero = 0;
  }
  return zero;
}

/** Stream counters are cumulative snapshots, not increments. Keep raw Anthropic
 * inputs separate so a later output-only delta cannot discard or double-count cache. */
export interface Snapshot extends LogTokenUsage {
  prompt?: number;
  inputIncludesCache?: boolean;
  read?: number;
  write?: number;
  candidates?: number;
  thoughts?: number;
  total?: number;
}

function mergeUsage(s: Snapshot, u: LogObject): void {
  const promptDetails = asLogObject(u.prompt_tokens_details ?? u.promptTokensDetails);
  const inputDetails = asLogObject(u.input_tokens_details ?? u.inputTokensDetails);
  s.prompt = count(
    u.prompt_tokens,
    u.promptTokens,
    u.promptTokenCount,
    u.prompt_token_count,
    s.prompt
  );
  s.inputTokens = count(u.input_tokens, u.inputTokens, s.inputTokens);
  s.total = count(u.total_tokens, u.totalTokens, u.totalTokenCount, u.total_token_count, s.total);
  s.outputTokens = count(
    u.completion_tokens,
    u.completionTokens,
    u.output_tokens,
    u.outputTokens,
    s.outputTokens
  );
  s.read = count(u.cache_read_input_tokens, u.cacheReadInputTokens, s.read);
  s.write = count(u.cache_creation_input_tokens, u.cacheCreationInputTokens, s.write);
  s.cacheTokens = count(
    promptDetails?.cached_tokens,
    promptDetails?.cachedTokens,
    inputDetails?.cached_tokens,
    inputDetails?.cachedTokens,
    u.cache_read_input_tokens,
    u.cacheReadInputTokens,
    u.effectiveCachedTokens,
    u.prompt_cache_hit_tokens,
    u.promptCacheHitTokens,
    u.cached_input_tokens,
    u.cacheTokens,
    u.cache_tokens,
    u.cached_tokens,
    u.cachedTokens,
    u.cache_read_tokens,
    u.cachedContentTokenCount,
    u.cached_content_token_count,
    s.cacheTokens
  );
  s.candidates = count(u.candidatesTokenCount, u.candidates_token_count, s.candidates);
  s.thoughts = count(u.thoughtsTokenCount, u.thoughts_token_count, s.thoughts);
}

export function mergeEvent(s: Snapshot, event: LogObject): void {
  // Only inspect protocol envelopes, never generated content or tool arguments.
  const data = asLogObject(event.data);
  for (const envelope of [
    event,
    data,
    asLogObject(event.result),
    asLogObject(event.message),
    asLogObject(event.delta),
    asLogObject(event.metadata),
    asLogObject(event.response),
    asLogObject(data?.response),
    asLogObject(data?.message),
  ]) {
    if (!envelope) {
      continue;
    }
    const usage =
      asLogObject(envelope.usage) ??
      asLogObject(envelope.usageMetadata) ??
      asLogObject(envelope.usage_metadata);
    if (usage) {
      mergeUsage(s, usage);
      // Some Responses gateways additionally mirror the cached subset in
      // Anthropic-style fields. The Responses input count is already inclusive.
      if (
        envelope.object === "response" ||
        usage.input_tokens_details ||
        usage.inputTokensDetails
      ) {
        s.inputIncludesCache = true;
      }
    }
  }
}

/** Chat and Gemini report the full prompt. Anthropic normally excludes cache
 * reads and writes. Some gateways mirror these fields on inclusive counts. */
function totalInput(s: Snapshot): number | undefined {
  if (s.inputTokens === undefined) {
    return s.prompt;
  }
  const totalMatches =
    s.total !== undefined &&
    s.total > 0 &&
    s.outputTokens !== undefined &&
    s.total === s.inputTokens + s.outputTokens;
  const extra = s.inputIncludesCache || totalMatches ? 0 : (s.read ?? 0) + (s.write ?? 0);
  return count(s.prompt, s.inputTokens + extra);
}

export function normalizedUsage(s: Snapshot): LogTokenUsage {
  const generated =
    s.candidates === undefined && s.thoughts === undefined
      ? undefined
      : (s.candidates ?? 0) + (s.thoughts ?? 0);
  const result: LogTokenUsage = {};
  const inputTokens = totalInput(s);
  const outputTokens = count(s.outputTokens, generated);
  if (inputTokens !== undefined) {
    result.inputTokens = inputTokens;
  }
  if (outputTokens !== undefined) {
    result.outputTokens = outputTokens;
  }
  if (s.cacheTokens !== undefined) {
    result.cacheTokens = s.cacheTokens;
  }
  return result;
}

/** Project the same prompt accounting used by logs onto the Chat wire. */
export function chatUsage(usage: object) {
  const snapshot: Snapshot = {};
  mergeEvent(snapshot, { usage });
  const counts = normalizedUsage(snapshot);
  const prompt = counts.inputTokens ?? 0,
    output = counts.outputTokens ?? 0;
  const u = usage as LogObject;
  const reasoning = count(
    asLogObject(u.output_tokens_details)?.reasoning_tokens,
    asLogObject(u.completion_tokens_details)?.reasoning_tokens
  );
  return {
    ["prompt_tokens"]: prompt,
    ["completion_tokens"]: output,
    ["total_tokens"]: snapshot.total || prompt + output,
    ...(counts.cacheTokens !== undefined
      ? { ["prompt_tokens_details"]: { ["cached_tokens"]: counts.cacheTokens } }
      : {}),
    ...(reasoning !== undefined
      ? { ["completion_tokens_details"]: { ["reasoning_tokens"]: reasoning } }
      : {}),
  };
}
