import { resolveAutomaticPlatformRule, type PlatformRuleWire } from "../../shared/platformRules";
import type { AliasHashProtocol } from "../../shared/aliasHash";
import type { CodexOverrides, ModelCapabilities } from "./profiles";

export type ToolScope = boolean | "auto" | "responses" | "chat" | "unknown";
export type ModelConnection = { wire: PlatformRuleWire; azure: boolean; gateway: boolean };

/** Only expose protocol facts to the settings UI, never credentials or the provider URL. */
export function modelConnection(provider: {
  providerType?: AliasHashProtocol;
  baseUrl?: string;
  platformRule?: string;
  openaiCompat?: string;
}): ModelConnection {
  const url = provider.baseUrl ?? "";
  const platform =
    provider.platformRule && provider.platformRule !== "auto"
      ? provider.platformRule
      : resolveAutomaticPlatformRule(url, provider.openaiCompat);
  const azure = platform === "azure-openai";
  return {
    wire:
      provider.providerType === "anthropic"
        ? "anthropic"
        : provider.providerType === "openai_chat"
          ? "chat"
          : "responses",
    azure,
    gateway: !azure && !/^https:\/\/api\.openai\.com(?:\/|$)/i.test(url),
  };
}

/** Azure Foundry: https://learn.microsoft.com/azure/foundry/openai/how-to/reasoning */
const responsesOnly = new Set([
  "gpt-6-astra",
  "gpt-6.1-sol",
  "gpt-6.2-astra",
  "gpt-6.2-sol",
  "gpt-6.3-astra",
]);
const chatWithoutReasoning = new Set(["gpt-6-sol", "gpt-6-luna", "gpt-6.1-terra"]);
function modelName(id: string) {
  return id
    .toLowerCase()
    .split(/[:/]/)
    .pop()!
    .replace(/-20\d\d-?\d\d-?\d\d$/, "");
}
function support(scope: ToolScope, wire: PlatformRuleWire, preset: boolean | null) {
  if (typeof scope === "boolean") {
    return scope;
  }
  if (scope === "auto") {
    return preset;
  }
  if (scope === "unknown") {
    return null;
  }
  return wire === scope;
}

/** Catalog and UI use the expected Codex wire. The proxy passes the actual final wire.
 * Unknown means unverified, not a prohibition on a third-party gateway. */
export function resolveModelCapabilities(
  modelId: string,
  connection: ModelConnection,
  global: ModelCapabilities,
  client: CodexOverrides = {},
  bulkImage?: boolean
) {
  const { wire, azure } = connection;
  const id = modelName(modelId);
  const gpt6 = /^gpt-6(?:[.-]|$)/.test(id);
  const requiresResponses = azure && wire === "chat" && responsesOnly.has(id);
  const noReasoning = azure && wire === "chat" && chatWithoutReasoning.has(id);
  const preset = gpt6 && wire === "responses" ? true : null;
  const modelTools = support(global.tools, wire, noReasoning ? true : preset);
  const modelParallel = support(global.parallelTools, wire, preset);
  const tools = requiresResponses ? false : (client.tools ?? modelTools);
  const parallelTools = tools === false ? false : (client.parallelTools ?? modelParallel);
  // The Chat and Messages adapters cannot round-trip deferred tool definitions.
  // Eligibility is not a claim that a particular Responses provider supports them.
  const canTryToolSearch = wire === "responses" && tools !== false;
  const reasoning = client.reasoning ?? global.reasoning;
  return {
    image: client.image ?? bulkImage ?? global.image,
    reasoning,
    tools,
    parallelTools,
    requiresResponses,
    noReasoningWithTools: noReasoning && tools !== false,
    preferResponses: gpt6 && wire === "chat" && parallelTools === null,
    // Advertise and request parallel calls only with positive support.
    allowParallel: parallelTools === true,
    canTryToolSearch,
    toolSearch: canTryToolSearch && client.toolSearch === true,
    gateway: gpt6 && connection.gateway,
  };
}
