import { isGoogleAIPlatform } from "../../shared/googleAIPlatform";
import { resolveAutomaticPlatformRule, type PlatformRuleWire } from "../../shared/platformRules";
import type { AliasHashProtocol } from "../../shared/aliasHash";
import type { CodexOverrides, ModelCapabilities } from "./profiles";

export type ToolScope = boolean | "auto" | "responses" | "chat" | "unknown";
export type ModelConnection = {
  wire: PlatformRuleWire;
  azure: boolean;
  gateway: boolean;
  platform?: string;
  nativeGemini?: boolean;
};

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
    ...(platform ? { platform } : {}),
    ...(isGoogleAIPlatform(url) ? { nativeGemini: true } : {}),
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

// Advertise only documented model + platform combinations; a matching ID on
// an unrelated gateway is not enough. See docs/provider-presets.md.
const partnerTools: Record<string, readonly string[]> = {
  xai: ["grok-4.7", "grok-4.6", "grok-4.5", "grok-4.3"],
  glm: ["glm-5.4", "glm-5.3", "glm-5.3-flash", "glm-5.3-flashx"],
  xiaomimimo: ["mimo-v2.6-pro", "mimo-v2.6-flash", "mimo-v2.6-pro-ultraspeed"],
  deepseek: ["deepseek-flash", "deepseek-v4-pro"],
  minimax: ["minimax-m4", "minimax-m4-highspeed", "minimax-m3.1-flash"],
  longcat: ["longcat-2.5", "longcat-2.6-flash-preview"],
  gemini: [
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
    "gemini-helium",
    "gemini-4-neon",
    "gemini-4-carbon",
    "gemini-3.5-flash-lite",
  ],
};

function partnerReasoningLevels(platform: string, id: string) {
  if (platform === "deepseek" || id === "glm-5.4") {
    return ["low", "high", "max"];
  }
  if (platform === "xai") {
    if (id === "grok-4.3") {
      return ["low", "medium"];
    }
    if (id === "grok-4.5") {
      return ["low", "medium", "high"];
    }
  }
  return undefined;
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
  const platform =
    connection.platform === "xiaomimimo-token-plan" ? "xiaomimimo" : connection.platform;
  const partner =
    platform &&
    Object.prototype.hasOwnProperty.call(partnerTools, platform) &&
    partnerTools[platform].includes(id);
  const gptResponses = gpt6 && wire === "responses";
  const parallelResponses =
    partner &&
    wire === "responses" &&
    (platform === "deepseek" || platform === "longcat" || id === "minimax-m4" || id === "glm-5.4");
  const xaiParallel = partner && platform === "xai" && (wire === "chat" || wire === "responses");
  const codexEfforts =
    partner && wire === "responses" ? partnerReasoningLevels(platform, id) : undefined;
  const modelTools = support(
    global.tools,
    wire,
    noReasoning || gptResponses || partner ? true : null
  );
  const modelParallel = support(
    global.parallelTools,
    wire,
    gptResponses || parallelResponses || xaiParallel ? true : null
  );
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
    codexEfforts,
    canTryToolSearch,
    toolSearch: canTryToolSearch && client.toolSearch === true,
    gateway: gpt6 && connection.gateway,
  };
}
