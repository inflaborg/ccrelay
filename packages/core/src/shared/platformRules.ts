/**
 * Built-in platform rule catalog. Browser-safe: no Node imports.
 * Order is match order. `xiaomimimo` must stay before `xiaomimimo-token-plan`.
 */

import { isGoogleAIPlatform } from "./googleAIPlatform";
import {
  hostnameMatchesDomain,
  hostnameMatchesDomainOrSubdomain,
  normalizedHostnameFromBaseUrl,
} from "./hostname";

export const PLATFORM_RULE_IDS = [
  "glm",
  "xiaomimimo",
  "xiaomimimo-token-plan",
  "minimax",
  "azure-openai",
  "gemini",
  "deepseek",
  "longcat",
  "xai",
] as const;

export type PlatformRuleId = (typeof PLATFORM_RULE_IDS)[number];

/** Provider setting: automatic hostname match, no platform rule, or one built-in rule. */
export type PlatformRuleSetting = "auto" | "none" | PlatformRuleId;

export type PlatformRuleWire = "chat" | "responses" | "anthropic";

export interface PlatformRuleCatalogEntry {
  id: PlatformRuleId;
  domains?: readonly string[];
  domainParents?: readonly string[];
  /** Provider protocols this rule changes. */
  wires: readonly PlatformRuleWire[];
}

export const PLATFORM_RULE_CATALOG: readonly PlatformRuleCatalogEntry[] = [
  {
    id: "glm",
    domains: ["api.z.ai", "open.bigmodel.cn"],
    wires: ["chat", "anthropic"],
  },
  {
    id: "xiaomimimo",
    domains: ["api.xiaomimimo.com"],
    wires: ["chat"],
  },
  {
    id: "xiaomimimo-token-plan",
    domainParents: ["xiaomimimo.com"],
    wires: ["chat"],
  },
  {
    id: "minimax",
    domains: ["api.minimax.io", "api.minimax.cn", "api.minimaxi.com"],
    wires: ["chat"],
  },
  {
    id: "azure-openai",
    domainParents: ["cognitiveservices.azure.com", "openai.azure.com", "services.ai.azure.com"],
    wires: ["chat", "responses"],
  },
  {
    id: "gemini",
    domains: ["generativelanguage.googleapis.com"],
    wires: ["chat"],
  },
  {
    id: "deepseek",
    domains: ["api.deepseek.com"],
    wires: ["chat"],
  },
  {
    id: "longcat",
    domains: ["api.longcat.chat"],
    wires: ["chat", "anthropic"],
  },
  {
    id: "xai",
    domainParents: ["api.x.ai", "api.grok.com"],
    wires: ["chat", "responses"],
  },
];

const RULE_ID_SET = new Set<string>(PLATFORM_RULE_IDS);

export function isPlatformRuleId(value: string): value is PlatformRuleId {
  return RULE_ID_SET.has(value);
}

export function isPlatformRuleSetting(value: string): value is PlatformRuleSetting {
  return value === "auto" || value === "none" || isPlatformRuleId(value);
}

export function platformRuleCatalogEntry(id: PlatformRuleId): PlatformRuleCatalogEntry {
  const entry = PLATFORM_RULE_CATALOG.find(item => item.id === id);
  if (!entry) {
    throw new Error(`Unknown platform rule: ${id}`);
  }
  return entry;
}

/** Rules that change requests for this provider protocol. */
export function platformRulesForProviderType(
  providerType: "anthropic" | "openai" | "openai_chat" | "openai_responses"
): readonly PlatformRuleCatalogEntry[] {
  const wires: readonly PlatformRuleWire[] =
    providerType === "anthropic"
      ? ["anthropic"]
      : providerType === "openai"
        ? ["chat", "responses"]
        : providerType === "openai_responses"
          ? ["responses"]
          : ["chat"];
  return PLATFORM_RULE_CATALOG.filter(entry => entry.wires.some(wire => wires.includes(wire)));
}

function catalogEntryMatches(hostname: string, entry: PlatformRuleCatalogEntry): boolean {
  for (const host of entry.domains ?? []) {
    if (hostnameMatchesDomain(hostname, host)) {
      return true;
    }
  }
  for (const parent of entry.domainParents ?? []) {
    if (hostnameMatchesDomainOrSubdomain(hostname, parent)) {
      return true;
    }
  }
  return false;
}

/** First catalog entry whose hostname matches `baseUrl`. */
export function detectPlatformRuleId(baseUrl: string): PlatformRuleId | undefined {
  if (isGoogleAIPlatform(baseUrl)) {
    return "gemini";
  }
  const hostname = normalizedHostnameFromBaseUrl(baseUrl);
  if (!hostname) {
    return undefined;
  }
  for (const entry of PLATFORM_RULE_CATALOG) {
    if (catalogEntryMatches(hostname, entry)) {
      return entry.id;
    }
  }
  return undefined;
}

/**
 * Rule that automatic mode would apply.
 * A matched hostname wins over `openaiCompat: azure_openai`.
 */
export function resolveAutomaticPlatformRule(
  baseUrl: string,
  openaiCompat?: string
): PlatformRuleId | undefined {
  const detected = detectPlatformRuleId(baseUrl);
  if (detected) {
    return detected;
  }
  if (openaiCompat === "azure_openai") {
    return "azure-openai";
  }
  return undefined;
}
