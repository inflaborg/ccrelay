/**
 * Flatten Responses `namespace` tools into unique Chat/Anthropic function names,
 * then restore `name` + `namespace` on the way back to a Responses client.
 *
 * Restore looks up the per-request alias table only. Names are never split on `__`,
 * because ordinary tools (including Claude MCP tools) may already use that shape.
 */

import { sha1Hex } from "../../shared/sha1";
import type { ResponsesRequestEcho } from "../../types";

/** Chat Completions / many Anthropic-compatible gateways cap function names at 64. */
export const RESPONSES_TOOL_ALIAS_MAX_LEN = 64;

const HASH_LEN = 8;

export interface NamespacedToolIdentity {
  namespace: string;
  name: string;
}

/** Alias → original namespace tool. Internal; not echoed to the client. */
export type ResponsesToolNameAliasMap = Record<string, NamespacedToolIdentity>;

export interface RestoredResponsesToolName {
  name: string;
  namespace?: string;
}

function identityKey(namespace: string, name: string): string {
  return `${namespace}\0${name}`;
}

function preferredAlias(namespace: string, name: string): string {
  return `${namespace}__${name}`;
}

function hashedAlias(namespace: string, name: string, used: Set<string>): string {
  const digest = sha1Hex(identityKey(namespace, name));
  const base = preferredAlias(namespace, name);
  for (let n = HASH_LEN; n <= digest.length; n += 2) {
    const suffix = `_${digest.slice(0, n)}`;
    const maxBase = Math.max(1, RESPONSES_TOOL_ALIAS_MAX_LEN - suffix.length);
    const candidate = `${base.slice(0, maxBase)}${suffix}`.slice(0, RESPONSES_TOOL_ALIAS_MAX_LEN);
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return digest.slice(0, RESPONSES_TOOL_ALIAS_MAX_LEN);
}

function collectTopLevelReservedNames(tools: unknown[]): Set<string> {
  const reserved = new Set<string>();
  for (const t of tools) {
    if (!t || typeof t !== "object") {
      continue;
    }
    const o = t as Record<string, unknown>;
    if ((o.type === "function" || o.type === "custom") && typeof o.name === "string" && o.name) {
      reserved.add(o.name);
    }
  }
  return reserved;
}

function collectNamespacedTools(tools: unknown[]): NamespacedToolIdentity[] {
  const out: NamespacedToolIdentity[] = [];
  for (const t of tools) {
    if (!t || typeof t !== "object") {
      continue;
    }
    const o = t as Record<string, unknown>;
    if (o.type !== "namespace" || !Array.isArray(o.tools)) {
      continue;
    }
    const namespace = typeof o.name === "string" ? o.name : "";
    if (!namespace) {
      continue;
    }
    for (const inner of o.tools as unknown[]) {
      if (!inner || typeof inner !== "object") {
        continue;
      }
      const inn = inner as Record<string, unknown>;
      if (
        (inn.type === "function" || inn.type === "custom") &&
        typeof inn.name === "string" &&
        inn.name
      ) {
        out.push({ namespace, name: inn.name });
      }
    }
  }
  return out;
}

/**
 * Build a stable alias table from a Responses `tools` list (already merged with
 * `input[].additional_tools`). Top-level function/custom names are never rewritten.
 */
export function buildResponsesToolNameAliasMap(tools: unknown[]): ResponsesToolNameAliasMap {
  const reserved = collectTopLevelReservedNames(tools);
  const used = new Set(reserved);
  const aliases: ResponsesToolNameAliasMap = {};
  const seen = new Set<string>();

  for (const tool of collectNamespacedTools(tools)) {
    const key = identityKey(tool.namespace, tool.name);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    const preferred = preferredAlias(tool.namespace, tool.name);
    const alias =
      preferred.length <= RESPONSES_TOOL_ALIAS_MAX_LEN && !used.has(preferred)
        ? preferred
        : hashedAlias(tool.namespace, tool.name, used);
    used.add(alias);
    aliases[alias] = { namespace: tool.namespace, name: tool.name };
  }
  return aliases;
}

/** Reverse lookup: namespace + inner name → alias, if this request assigned one. */
export function aliasForNamespacedTool(
  aliases: ResponsesToolNameAliasMap | undefined,
  namespace: string | undefined,
  name: string
): string {
  if (!aliases || !namespace || !name) {
    return name;
  }
  for (const [alias, ident] of Object.entries(aliases)) {
    if (ident.namespace === namespace && ident.name === name) {
      return alias;
    }
  }
  return name;
}

/**
 * Restore a wire function name using the request alias table.
 * Unknown names pass through unchanged and never gain a guessed namespace.
 */
export function restoreResponsesToolName(
  wireName: string,
  echo?: ResponsesRequestEcho
): RestoredResponsesToolName {
  const hit = echo?.toolNameAliases?.[wireName];
  if (hit) {
    return { name: hit.name, namespace: hit.namespace };
  }
  return { name: wireName };
}

/** Fields to put on a Responses `function_call` item after restore. */
export function restoredFunctionCallNameFields(
  wireName: string,
  echo?: ResponsesRequestEcho
): { name: string; namespace?: string } {
  const restored = restoreResponsesToolName(wireName, echo);
  return restored.namespace
    ? { name: restored.name, namespace: restored.namespace }
    : { name: restored.name };
}
