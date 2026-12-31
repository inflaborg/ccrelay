import { GOOGLE_AI_PLATFORM_BASE } from "@ccrelay/shared/googleAIPlatform";
import type { PartnerPreset } from "./types";
import { partnerPresetSortIndex } from "../providerSortOrder";

/** Known vendor tokens → preferred display casing */
const VENDOR_DISPLAY: Record<string, string> = {
  glm: "GLM",
  grok: "Grok",
  gpt: "GPT",
  mimo: "MiMo",
  minimax: "MiniMax",
  gemini: "Gemini",
  deepseek: "DeepSeek",
  claude: "Claude",
  llama: "Llama",
  qwen: "Qwen",
  longcat: "LongCat",
  flashx: "FlashX",
  ultraspeed: "UltraSpeed",
};

/**
 * Turn an upstream model id (hyphen-separated) into a human display name:
 * hyphen → space; known vendors (glm, gpt, …) use brand casing; numeric / version-like segments kept readable.
 */
export function upstreamModelIdToDisplayName(upstreamId: string): string {
  const id = upstreamId.trim();
  if (!id) {
    return id;
  }
  return id
    .split("-")
    .map(part => displayNameSegment(part))
    .filter(s => s.length > 0)
    .join(" ");
}

function displayNameSegment(part: string): string {
  const trimmed = part.trim();
  if (!trimmed) {
    return "";
  }
  if (/^[\d.]+$/.test(trimmed)) {
    return trimmed;
  }
  if (/^v[\d.]+$/i.test(trimmed)) {
    return "V" + trimmed.slice(1).toLowerCase();
  }
  if (/[a-z][A-Z]/.test(trimmed)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (VENDOR_DISPLAY[lower]) {
    return VENDOR_DISPLAY[lower];
  }
  if (/^[a-z]+$/i.test(trimmed)) {
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** One wizard textarea line: ensure `id;display` with generated display when display is empty. */
function expandWizardModelLineDefault(line: string): string {
  const s = line.trim();
  if (!s) {
    return s;
  }
  const i = s.indexOf(";");
  if (i === -1) {
    return `${s};${upstreamModelIdToDisplayName(s)}`;
  }
  const id = s.slice(0, i).trim();
  const dn = s.slice(i + 1).trim();
  if (!id) {
    return s;
  }
  if (dn.length === 0) {
    return `${id};${upstreamModelIdToDisplayName(id)}`;
  }
  return `${id};${dn}`;
}

/** Newline-separated default model list for textarea value / placeholder */
export function defaultModelIdsAsText(preset: PartnerPreset): string {
  return preset.defaultModelIds.map(expandWizardModelLineDefault).join("\n");
}

/** OpenAI official Chat API base + Anthropic official API base (editable; defaults prefilled). */
export const GENERIC_ENDPOINT_PRESETS: readonly PartnerPreset[] = [
  {
    id: "generic-openai-chat",
    nameKey: "wizard.brand.genericOpenaiCompat",
    mode: "inject",
    idPrefix: "openai-chat",
    namePrefix: "OpenAI-Chat",
    defaultModelIds: [],
    defaultCustomModels: false,
    authHeader: "authorization",
    requireUserBaseUrl: true,
    defaultUserBaseUrl: "https://api.openai.com/v1",
    options: [],
    segmentRules: [],
    variants: [
      {
        providerType: "openai_chat",
        urlTemplate: "{userBaseUrl}",
        idSuffix: "upstream",
        nameSuffix: "",
      },
    ],
  },
  {
    id: "generic-anthropic",
    nameKey: "wizard.brand.genericAnthropic",
    mode: "inject",
    idPrefix: "anthropic",
    namePrefix: "Anthropic",
    defaultModelIds: [],
    defaultCustomModels: false,
    authHeader: "authorization",
    requireUserBaseUrl: true,
    defaultUserBaseUrl: "https://api.anthropic.com",
    options: [],
    segmentRules: [],
    variants: [
      {
        providerType: "anthropic",
        urlTemplate: "{userBaseUrl}",
        idSuffix: "upstream",
        nameSuffix: "",
      },
    ],
  },
];

/** Reviewed 2026-12-31. Sources and endpoint notes: docs/provider-presets.md.
 * The first model is also the default wildcard target and connection test model. */
const PARTNER_PRESETS_LIST: PartnerPreset[] = [
  {
    id: "glm",
    nameKey: "wizard.brand.glm",
    mode: "inject",
    idPrefix: "glm",
    namePrefix: "GLM",
    defaultModelIds: ["glm-5.4", "glm-5.3", "glm-5.3-flash"],
    optionalModels: [
      { id: "glm-5.3-flashx", noteKey: "wizard.models.payAsYouGo", hideWhen: "plan" },
    ],
    defaultCustomModels: true,
    options: [
      {
        key: "region",
        label: "wizard.option.region",
        type: "select",
        options: [
          { value: "intl", label: "wizard.region.international" },
          { value: "cn", label: "wizard.region.china" },
        ],
        defaultValue: "intl",
      },
      {
        key: "plan",
        label: "wizard.option.codingPlan",
        type: "toggle",
        defaultValue: false,
      },
      {
        key: "responses",
        label: "wizard.option.addResponses",
        type: "toggle",
        defaultValue: false,
      },
    ],
    segmentRules: [
      {
        segmentKey: "regionHost",
        fromOption: "region",
        map: {
          intl: "https://api.z.ai",
          cn: "https://open.bigmodel.cn",
        },
      },
      {
        segmentKey: "regionTag",
        fromOption: "region",
        map: {
          intl: "intl",
          cn: "cn",
        },
      },
      {
        segmentKey: "planPath",
        fromOption: "plan",
        map: {
          true: "/api/coding/paas/v4",
          false: "/api/paas/v4",
        },
      },
    ],
    variants: [
      {
        providerType: "anthropic",
        urlTemplate: "{regionHost}/api/anthropic",
        idSuffix: "{regionTag}-anthropic",
        nameSuffix: "{regionTag}-Anthropic",
      },
      {
        providerType: "openai_chat",
        urlTemplate: "{regionHost}{planPath}",
        idSuffix: "{regionTag}-openai",
        nameSuffix: "{regionTag}-OpenAI",
      },
      {
        enabledBy: "responses",
        providerType: "openai_responses",
        urlTemplate: "{regionHost}/api/v1",
        idSuffix: "{regionTag}-responses",
        nameSuffix: "{regionTag}-Responses",
      },
    ],
  },
  {
    id: "xiaomi",
    nameKey: "wizard.brand.xiaomi",
    mode: "inject",
    idPrefix: "mimo",
    namePrefix: "MiMo",
    defaultModelIds: ["mimo-v2.6-pro", "mimo-v2.6-flash"],
    optionalModels: [
      {
        id: "mimo-v2.6-pro-ultraspeed",
        noteKey: "wizard.models.specialAccess",
        hideWhen: "tokenPlan",
      },
    ],
    defaultCustomModels: true,
    authHeader: "authorization",
    authHeaderWhen: { optionKey: "tokenPlan", equals: true },
    options: [
      {
        key: "tokenPlan",
        label: "wizard.option.tokenPlan",
        type: "toggle",
        defaultValue: false,
      },
      {
        key: "region",
        dependsOn: "tokenPlan",
        label: "wizard.option.region",
        type: "select",
        options: [
          { value: "intl", label: "wizard.region.singapore" },
          { value: "cn", label: "wizard.region.china" },
          { value: "eu", label: "wizard.region.europe" },
        ],
        defaultValue: "intl",
      },
    ],
    segmentRules: [
      {
        segmentKey: "regionTag",
        fromOption: "region",
        map: {
          intl: "intl",
          cn: "cn",
          eu: "eu",
        },
      },
    ],
    compositeSegments: [
      {
        segmentKey: "host",
        optionKeys: ["tokenPlan", "region"],
        map: {
          true_intl: "https://token-plan-sgp.xiaomimimo.com",
          true_cn: "https://token-plan-cn.xiaomimimo.com",
          false_intl: "https://api.xiaomimimo.com",
          true_eu: "https://token-plan-ams.xiaomimimo.com",
        },
      },
    ],
    variants: [
      {
        providerType: "openai",
        urlTemplate: "{host}/v1",
        idSuffix: "{regionTag}-openai",
        nameSuffix: "{regionTag}-OpenAI",
      },
      {
        providerType: "anthropic",
        urlTemplate: "{host}/anthropic",
        idSuffix: "{regionTag}-anthropic",
        nameSuffix: "{regionTag}-Anthropic",
      },
    ],
  },
  {
    id: "azure-openai",
    nameKey: "wizard.brand.azure",
    mode: "inject",
    idPrefix: "azure",
    namePrefix: "Azure-OpenAI",
    defaultModelIds: [
      "gpt-6.3-astra",
      "gpt-6.2-astra",
      "gpt-6.2-sol",
      "gpt-6.1-terra",
      "gpt-6-sol",
      "gpt-6-luna",
    ],
    defaultCustomModels: true,
    authHeader: "authorization",
    requireUserBaseUrl: true,
    options: [],
    segmentRules: [],
    variants: [
      {
        providerType: "openai",
        urlTemplate: "{userBaseUrl}",
        idSuffix: "gpt",
        nameSuffix: "",
        overrides: { platformRule: "azure-openai" },
      },
    ],
  },
  {
    id: "minimax",
    nameKey: "wizard.brand.minimax",
    mode: "inject",
    idPrefix: "minimax",
    namePrefix: "MiniMax",
    defaultModelIds: ["MiniMax-M4", "MiniMax-M3.1-Flash"],
    optionalModels: [{ id: "MiniMax-M4-Highspeed", noteKey: "wizard.models.payAsYouGo" }],
    defaultCustomModels: true,
    options: [
      {
        key: "region",
        label: "wizard.option.region",
        type: "select",
        options: [
          { value: "intl", label: "wizard.region.international" },
          { value: "cn", label: "wizard.region.china" },
        ],
        defaultValue: "intl",
      },
    ],
    segmentRules: [
      {
        segmentKey: "regionHost",
        fromOption: "region",
        map: {
          intl: "https://api.minimax.io",
          cn: "https://api.minimax.cn",
        },
      },
      {
        segmentKey: "regionTag",
        fromOption: "region",
        map: {
          intl: "intl",
          cn: "cn",
        },
      },
    ],
    variants: [
      {
        providerType: "openai",
        urlTemplate: "{regionHost}/v1",
        idSuffix: "{regionTag}-openai",
        nameSuffix: "{regionTag}-OpenAI",
      },
      {
        providerType: "anthropic",
        urlTemplate: "{regionHost}/anthropic",
        idSuffix: "{regionTag}-anthropic",
        nameSuffix: "{regionTag}-Anthropic",
      },
    ],
  },
  {
    id: "xai",
    nameKey: "wizard.brand.xai",
    mode: "inject",
    idPrefix: "xai",
    namePrefix: "xAI Grok",
    defaultModelIds: ["grok-4.7", "grok-4.6", "grok-4.5", "grok-4.3"],
    defaultCustomModels: true,
    authHeader: "authorization",
    fixedBaseUrl: "https://api.grok.com/v1",
    options: [],
    segmentRules: [],
    variants: [
      {
        providerType: "openai",
        urlTemplate: "{fixedBaseUrl}",
        idSuffix: "grok",
        nameSuffix: "",
      },
    ],
  },
  {
    id: "gemini-openai",
    nameKey: "wizard.brand.geminiOpenai",
    mode: "inject",
    idPrefix: "gemini",
    namePrefix: "Gemini-OpenAI",
    defaultModelIds: [
      "gemini-helium",
      "gemini-4-carbon;Gemini Carbon",
      "gemini-4-neon;Gemini Neon",
      "gemini-3.5-flash-lite;Gemini 3.5 Flash-Lite",
    ],
    defaultCustomModels: true,
    fixedBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    options: [],
    segmentRules: [],
    variants: [
      {
        providerType: "openai_chat",
        urlTemplate: "{fixedBaseUrl}",
        idSuffix: "openai",
        nameSuffix: "",
      },
    ],
  },
  {
    id: "gemini-vertex",
    nameKey: "wizard.brand.geminiVertex",
    mode: "inject",
    idPrefix: "gemini",
    namePrefix: "Gemini-Vertex",
    authHeader: "x-goog-api-key",
    defaultModelIds: ["gemini-3.8-flash", "gemini-3.5-flash-lite;Gemini 3.5 Flash-Lite"],
    optionalModels: ["gemini-helium", "gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen"].map(
      id => ({
        id,
        noteKey: "wizard.models.checkAccess",
      })
    ),
    defaultCustomModels: true,
    fixedBaseUrl: GOOGLE_AI_PLATFORM_BASE,
    options: [],
    segmentRules: [],
    // Native generateContent is bridged at the Chat boundary for all clients.
    variants: [
      {
        providerType: "openai_chat",
        urlTemplate: "{fixedBaseUrl}",
        idSuffix: "vertex",
        nameSuffix: "",
        overrides: { platformRule: "gemini" },
      },
    ],
  },
  {
    id: "astraflow",
    nameKey: "wizard.brand.astraflow",
    mode: "inject",
    idPrefix: "astraflow",
    namePrefix: "Astraflow",
    defaultModelIds: [],
    defaultCustomModels: false,
    authHeader: "authorization",
    options: [
      {
        key: "region",
        label: "wizard.option.region",
        type: "select",
        options: [
          { value: "intl", label: "wizard.region.international" },
          { value: "cn", label: "wizard.region.china" },
        ],
        defaultValue: "intl",
      },
    ],
    segmentRules: [
      {
        segmentKey: "regionHost",
        fromOption: "region",
        map: {
          intl: "https://api.umodelverse.ai",
          cn: "https://api.modelverse.cn",
        },
      },
      {
        segmentKey: "regionTag",
        fromOption: "region",
        map: {
          intl: "intl",
          cn: "cn",
        },
      },
    ],
    variants: [
      {
        providerType: "openai_chat",
        urlTemplate: "{regionHost}/v1",
        idSuffix: "{regionTag}-openai",
        nameSuffix: "{regionTag}-OpenAI",
      },
    ],
  },
  {
    id: "deepseek",
    nameKey: "wizard.brand.deepseek",
    mode: "inject",
    idPrefix: "deepseek",
    namePrefix: "DeepSeek",
    defaultModelIds: ["deepseek-flash;DeepSeek V4.1 Flash", "deepseek-v4-pro"],
    defaultCustomModels: true,
    fixedBaseUrl: "https://api.deepseek.com",
    options: [],
    segmentRules: [],
    variants: [
      {
        providerType: "openai",
        urlTemplate: "{fixedBaseUrl}",
        idSuffix: "openai",
        nameSuffix: "OpenAI",
      },
      {
        providerType: "anthropic",
        urlTemplate: "https://api.deepseek.com/anthropic",
        idSuffix: "anthropic",
        nameSuffix: "Anthropic",
      },
    ],
  },
  {
    id: "longcat",
    nameKey: "wizard.brand.longcat",
    mode: "inject",
    idPrefix: "longcat",
    namePrefix: "LongCat",
    defaultModelIds: ["LongCat-2.5"],
    optionalModels: [{ id: "LongCat-2.6-Flash-Preview", noteKey: "wizard.models.preview" }],
    defaultCustomModels: true,
    authHeader: "authorization",
    options: [],
    segmentRules: [],
    variants: [
      {
        providerType: "openai",
        urlTemplate: "https://api.longcat.chat/openai/v1",
        idSuffix: "openai",
        nameSuffix: "OpenAI",
      },
      {
        providerType: "anthropic",
        urlTemplate: "https://api.longcat.chat/anthropic",
        idSuffix: "anthropic",
        nameSuffix: "Anthropic",
      },
    ],
  },
];

/** Partner vendors (合作商) in product display order. */
export const PARTNER_PRESETS: readonly PartnerPreset[] = [...PARTNER_PRESETS_LIST].sort(
  (a, b) => partnerPresetSortIndex(a.id) - partnerPresetSortIndex(b.id)
);

const ALL_PRESETS: readonly PartnerPreset[] = [...GENERIC_ENDPOINT_PRESETS, ...PARTNER_PRESETS];

export function getPresetById(id: string): PartnerPreset | undefined {
  return ALL_PRESETS.find(p => p.id === id);
}
