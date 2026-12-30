/**
 * Confirmed upstream response fingerprints. Absence is not counter-evidence.
 */

import type { PlatformRuleId } from "../../shared/platformRules";

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function usageRecord(body: Record<string, unknown>): Record<string, unknown> | undefined {
  return asRecord(body.usage);
}

/** Return a confirmed platform id when the raw upstream JSON carries a known field. */
export function detectResponseFingerprint(rawBody: string): PlatformRuleId | undefined {
  const trimmed = rawBody.trim();
  if (!trimmed.startsWith("{")) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  const body = asRecord(parsed);
  if (!body) {
    return undefined;
  }

  if (Array.isArray(body.prompt_filter_results) || body.prompt_filter_results !== undefined) {
    return "azure-openai";
  }
  if (body.base_resp !== undefined || body.input_sensitive !== undefined) {
    return "minimax";
  }
  const usage = usageRecord(body);
  if (usage && (usage.cost_in_usd_ticks !== undefined || body.cost_in_usd_ticks !== undefined)) {
    return "xai";
  }
  if (
    usage &&
    (usage.prompt_cache_hit_tokens !== undefined || usage.prompt_cache_miss_tokens !== undefined)
  ) {
    return "deepseek";
  }
  if (typeof body.request_id === "string" && body.request_id.length > 0) {
    return "glm";
  }
  return undefined;
}
