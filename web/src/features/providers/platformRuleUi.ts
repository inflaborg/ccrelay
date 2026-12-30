import {
  detectPlatformRuleId,
  isPlatformRuleSetting,
  platformRulesForProviderType,
  resolveAutomaticPlatformRule,
  type PlatformRuleSetting,
} from "@ccrelay/shared/platformRules";

export type ProviderProtocol = "anthropic" | "openai" | "openai_chat" | "openai_responses";

/** Dropdown value shown for a saved provider, including legacy Azure checkbox configs. */
export function displayedPlatformRule(input: {
  platformRule?: string;
  openaiCompat?: string;
  baseUrl?: string;
}): PlatformRuleSetting {
  const raw = input.platformRule?.trim();
  if (raw && isPlatformRuleSetting(raw) && raw !== "auto") {
    return raw;
  }
  if (raw === "auto") {
    return "auto";
  }
  if (input.openaiCompat === "azure_openai" && !detectPlatformRuleId(input.baseUrl ?? "")) {
    return "azure-openai";
  }
  return "auto";
}

export function platformRuleOptions(providerType: ProviderProtocol): PlatformRuleSetting[] {
  return ["auto", ...platformRulesForProviderType(providerType).map(entry => entry.id), "none"];
}

export function ruleAppliesToProtocol(
  rule: PlatformRuleSetting,
  providerType: ProviderProtocol
): boolean {
  if (rule === "auto" || rule === "none") {
    return true;
  }
  return platformRulesForProviderType(providerType).some(entry => entry.id === rule);
}

export function autoDetectLabelId(baseUrl: string, openaiCompat?: string): string | undefined {
  return resolveAutomaticPlatformRule(baseUrl, openaiCompat);
}

export function persistPlatformRule(rule: PlatformRuleSetting | undefined): string | undefined {
  if (!rule || rule === "auto") {
    return undefined;
  }
  return rule;
}
