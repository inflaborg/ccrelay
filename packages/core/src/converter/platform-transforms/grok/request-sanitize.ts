/**
 * Outbound Grok request cleanup for Chat Completions and Azure Responses.
 * Schema strategy differs: xAI keeps an expanded union, Azure Grok merges it.
 */

import { ScopedLogger } from "../../../utils/logger";
import { matchHostedToolRuleForBaseUrl, type PlatformMatchOptions } from "../matchRule";
import { isPlainObject } from "../passthrough";
import { normalizeGrokToolParameters, type GrokSchemaStrategy } from "./tool-schema";

const log = new ScopedLogger("GrokSanitize");

export type GrokSanitizePlatform = "xai" | "azure";

const EFFORT_FAMILIES = ["4.3", "4.5", "4.6", "4.7"] as const;
type GrokEffortFamily = (typeof EFFORT_FAMILIES)[number];

const KEPT_EFFORTS = new Set(["low", "medium", "high", "xhigh"]);

/** True when the wire model id names a Grok model, including `azure-` / `xai/` prefixes. */
export function isGrokModel(model: unknown): boolean {
  if (typeof model !== "string") {
    return false;
  }
  const bare = model.trim().toLowerCase();
  if (!bare) {
    return false;
  }
  const colon = bare.lastIndexOf(":");
  const id = colon >= 0 ? bare.slice(colon + 1) : bare;
  return /(?:^|[/:._-])grok(?:[-_.]|$)/.test(id) || id.startsWith("grok");
}

function grokEffortFamily(model: string): GrokEffortFamily | undefined {
  const id = model.trim().toLowerCase();
  for (const family of EFFORT_FAMILIES) {
    const escaped = family.replace(".", "\\.");
    const re = new RegExp(`grok[-_]?${escaped}(?:[^0-9]|$)`);
    if (re.test(id)) {
      return family;
    }
  }
  return undefined;
}

/**
 * Map a client effort onto a value the Grok model accepts.
 * `undefined` means omit the field.
 */
export function normalizeGrokReasoningEffort(
  effort: string,
  model: string,
  platform: GrokSanitizePlatform
): string | undefined {
  const family = grokEffortFamily(model);
  if (!family) {
    return undefined;
  }
  const raw = effort.trim().toLowerCase();
  if (!raw || raw === "auto") {
    return undefined;
  }
  if (raw === "none") {
    return platform === "xai" && family === "4.3" ? "none" : "low";
  }
  if (raw === "minimal") {
    return "low";
  }
  if (raw === "max" || raw === "ultracode") {
    return "xhigh";
  }
  if (KEPT_EFFORTS.has(raw)) {
    return raw;
  }
  return undefined;
}

function modelKeepsStop(model: unknown): boolean {
  return typeof model === "string" && model.toLowerCase().includes("non-reasoning");
}

function applySchemaToParameters(
  parameters: unknown,
  strategy: GrokSchemaStrategy,
  toolName: string
): Record<string, unknown> {
  const result = normalizeGrokToolParameters(parameters, strategy);
  if (result.warning) {
    log.warn(`[grok-schema] ${toolName || "(unnamed)"}: ${result.warning}`);
  }
  return result.parameters;
}

function sanitizeChatTools(body: Record<string, unknown>, strategy: GrokSchemaStrategy): void {
  const tools = body.tools;
  if (!Array.isArray(tools)) {
    return;
  }
  for (const entry of tools) {
    if (!isPlainObject(entry) || entry.type !== "function" || !isPlainObject(entry.function)) {
      continue;
    }
    const fn = entry.function;
    const name = typeof fn.name === "string" ? fn.name : "";
    fn.parameters = applySchemaToParameters(fn.parameters, strategy, name);
  }
}

function sanitizeResponsesTools(body: Record<string, unknown>, strategy: GrokSchemaStrategy): void {
  const tools = body.tools;
  if (!Array.isArray(tools)) {
    return;
  }
  for (const entry of tools) {
    if (!isPlainObject(entry) || entry.type !== "function") {
      continue;
    }
    const name = typeof entry.name === "string" ? entry.name : "";
    entry.parameters = applySchemaToParameters(entry.parameters, strategy, name);
  }
}

function dropEmptyTools(body: Record<string, unknown>): void {
  const tools = body.tools;
  if (tools === undefined) {
    if (body.tool_choice !== undefined) {
      delete body.tool_choice;
    }
    return;
  }
  if (!Array.isArray(tools) || tools.length === 0) {
    delete body.tools;
    delete body.tool_choice;
  }
}

function applyEffort(
  body: Record<string, unknown>,
  platform: GrokSanitizePlatform,
  field: "chat" | "responses"
): void {
  const model = typeof body.model === "string" ? body.model : "";
  if (field === "chat") {
    if (typeof body.reasoning_effort !== "string") {
      return;
    }
    const next = normalizeGrokReasoningEffort(body.reasoning_effort, model, platform);
    if (next === undefined) {
      delete body.reasoning_effort;
    } else {
      body.reasoning_effort = next;
    }
    return;
  }
  if (!isPlainObject(body.reasoning) || typeof body.reasoning.effort !== "string") {
    return;
  }
  const next = normalizeGrokReasoningEffort(body.reasoning.effort, model, platform);
  if (next === undefined) {
    delete body.reasoning.effort;
    if (Object.keys(body.reasoning).length === 0) {
      delete body.reasoning;
    }
  } else {
    body.reasoning.effort = next;
  }
}

function stripUnsupportedSampling(body: Record<string, unknown>): void {
  delete body.presence_penalty;
  delete body.frequency_penalty;
  if (!modelKeepsStop(body.model)) {
    delete body.stop;
  }
}

/**
 * Chat Completions cleanup shared by xAI and Azure Grok.
 */
export function grokChatSanitize(
  body: Record<string, unknown>,
  strategy: GrokSchemaStrategy,
  platform: GrokSanitizePlatform
): void {
  sanitizeChatTools(body, strategy);
  stripUnsupportedSampling(body);
  dropEmptyTools(body);
  applyEffort(body, platform, "chat");
}

/** xAI official Chat Completions. */
export function xaiChatSanitize(body: Record<string, unknown>): void {
  grokChatSanitize(body, "inline-union", "xai");
}

/** Azure Chat Completions, only when the mapped model is Grok. */
export function azureGrokChatSanitize(body: Record<string, unknown>): void {
  if (!isGrokModel(body.model)) {
    return;
  }
  grokChatSanitize(body, "merge", "azure");
}

/** Grok Responses body on Azure: merged tool schemas and Azure effort values. */
export function azureGrokResponsesSanitize(body: Record<string, unknown>): void {
  if (!isGrokModel(body.model)) {
    return;
  }
  sanitizeResponsesTools(body, "merge");
  stripUnsupportedSampling(body);
  dropEmptyTools(body);
  applyEffort(body, "azure", "responses");
}

/** Grok Responses body on the official xAI API: expanded union schemas and xAI effort values. */
export function xaiResponsesSanitize(body: Record<string, unknown>): void {
  if (!isGrokModel(body.model)) {
    return;
  }
  sanitizeResponsesTools(body, "inline-union");
  stripUnsupportedSampling(body);
  dropEmptyTools(body);
  applyEffort(body, "xai", "responses");
}

/**
 * True when Grok cleanup already normalized `reasoning_effort`, so the generic
 * OpenAI Chat sanitizer must not strip it again.
 */
export function grokSanitizeOwnsChatRequest(
  baseUrl: string,
  model: unknown,
  options: PlatformMatchOptions
): boolean {
  const rule = matchHostedToolRuleForBaseUrl(baseUrl, options);
  if (rule?.provider === "xai") {
    return true;
  }
  return rule?.provider === "azure-openai" && isGrokModel(model);
}
