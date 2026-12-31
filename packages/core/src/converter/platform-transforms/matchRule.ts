/**
 * Resolve a platform transform rule from a manual provider setting, hostname, and/or openaiCompat.
 */

import { isGoogleAIPlatform } from "../../shared/googleAIPlatform";
import type { OpenAICompat } from "../../types";
import { isPlatformRuleId, isPlatformRuleSetting } from "../../shared/platformRules";
import { normalizedHostnameFromBaseUrl } from "./hostname";
import { ruleHostnameMatches } from "./ruleHostname";
import { PLATFORM_TRANSFORM_RULES, type HostedToolRule } from "./rules";

export interface PlatformMatchOptions {
  /** When `azure_openai`, apply Azure Chat rules even if hostname is a custom router. */
  openaiCompat?: OpenAICompat;
  /**
   * Manual rule choice. `auto` or omitted keeps hostname matching.
   * A rule id forces that rule. `none` applies no platform rule.
   */
  platformRule?: string;
}

/** Match options taken from a provider. Empty object means automatic hostname matching. */
export function platformMatchOptions(provider: {
  openaiCompat?: OpenAICompat;
  platformRule?: string;
}): PlatformMatchOptions {
  const rule = provider.platformRule;
  return {
    openaiCompat: provider.openaiCompat,
    platformRule: rule && isPlatformRuleSetting(rule) ? rule : undefined,
  };
}

function ruleById(id: string): HostedToolRule | undefined {
  return PLATFORM_TRANSFORM_RULES.find(rule => rule.provider === id);
}

function azureOpenAiRule(): HostedToolRule | undefined {
  return ruleById("azure-openai");
}

/**
 * Manual `platformRule` wins. Otherwise the first matching hostname rule wins.
 * If none match and `openaiCompat` is `azure_openai`, return the Azure OpenAI rule.
 */
export function matchHostedToolRuleForBaseUrl(
  baseUrl: string,
  options: PlatformMatchOptions
): HostedToolRule | undefined {
  const setting = options.platformRule;
  if (setting === "none") {
    return undefined;
  }
  if (typeof setting === "string" && setting !== "auto" && isPlatformRuleId(setting)) {
    return ruleById(setting);
  }

  if (isGoogleAIPlatform(baseUrl)) {
    return ruleById("gemini");
  }
  const hostname = normalizedHostnameFromBaseUrl(baseUrl);
  if (hostname) {
    for (const rule of PLATFORM_TRANSFORM_RULES) {
      if (ruleHostnameMatches(hostname, rule)) {
        return rule;
      }
    }
  }
  if (options.openaiCompat === "azure_openai") {
    return azureOpenAiRule();
  }
  return undefined;
}
