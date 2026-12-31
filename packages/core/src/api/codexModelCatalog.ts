/**
 * Codex model catalog generation for ~/.codex/ccrelay-model-catalog.json
 * and model_catalog_json pointer in config.toml.
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  PROVIDER_TYPES,
  type Provider,
  type ProviderType,
  type SmartRoutingCatalogEntry,
} from "../types";
import { collectParsedCustomModelsDeduped } from "../converter/models-fallback";
import { loadModelProfiles, modelProfilesPath, writeJsonAtomically } from "../config/modelProfiles";
import { mappedModelId } from "../server/request/modelMapping";
import {
  codexBudget,
  defaultModelCapabilities,
  modelKey,
  smartModelIdentity,
  type ModelIdentity,
  type ModelProfile,
} from "../converter/model-meta/profiles";
import {
  modelConnection,
  resolveModelCapabilities,
  type ModelConnection,
} from "../converter/model-meta/toolCapabilities";
import { resolveModelMeta } from "../converter/model-meta/registry";
import { buildSmartRoutingModelDisplayName } from "../server/smartRouting/synthesizeModels";

export const CCRELAY_CODEX_MODEL_CATALOG_FILENAME = "ccrelay-model-catalog.json";

/**
 * Bump when generated catalog fields change in a way that existing files must be rewritten.
 * Files without this field are treated as version 0.
 */
export const CCRELAY_CODEX_CATALOG_SCHEMA_VERSION = 6;

/** Read a top-level TOML string key without importing the full clientConfig parser. */
function readTopLevelTomlString(content: string, key: string): string | undefined {
  const re = new RegExp(`^\\s*${key}\\s*=\\s*(.+?)\\s*$`, "m");
  const m = content.match(re);
  if (!m) {
    return undefined;
  }
  let val = m[1].trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1);
  }
  return val;
}

export interface CodexCatalogModelRef {
  slug: string;
  displayName: string;
  protocol?: ProviderType;
  identity?: ModelIdentity;
  connection?: ModelConnection;
}

/** Inherit global image support by default. Legacy bulk settings sit below per-model overrides. */
export interface CodexCatalogVision {
  inherit?: boolean;
  all: boolean;
  modelIds: string[];
}

export const DEFAULT_CODEX_CATALOG_VISION: CodexCatalogVision = {
  inherit: true,
  all: true,
  modelIds: [],
};

/** Protocols and individual slugs left out of the Codex catalog. */
export interface CodexCatalogExclude {
  protocols: ProviderType[];
  modelIds: string[];
}

export const DEFAULT_CODEX_CATALOG_EXCLUDE: CodexCatalogExclude = { protocols: [], modelIds: [] };

const CODEX_PROTOCOLS: readonly ProviderType[] = PROVIDER_TYPES;

const BASE_INSTRUCTIONS =
  "You are Codex, a coding agent. You and the user share the same workspace and collaborate to achieve the user's goals.";

/**
 * Efforts Codex can offer in `/model`. An empty list makes the picker fall back
 * to the client default (Medium) and hides `default_reasoning_level`.
 * `ultra` stays omitted: Codex treats it as multi-agent delegation, not an effort.
 * `max` is a real reasoning effort on gpt-5.6 and gpt-6 and is added per model.
 */
const CODEX_REASONING_LEVELS: ReadonlyArray<{ effort: string; description: string }> = [
  { effort: "low", description: "Fast responses with lighter reasoning" },
  { effort: "medium", description: "Balances speed and reasoning depth for everyday tasks" },
  { effort: "high", description: "Greater reasoning depth for complex problems" },
  { effort: "xhigh", description: "Extra high reasoning depth for complex problems" },
];

const CODEX_MAX_REASONING_LEVEL = {
  effort: "max",
  description: "Maximum reasoning depth for the hardest tasks",
};

function codexReasoningLevelsForSlug(
  slug: string,
  supported?: string[]
): Array<{ effort: string; description: string }> {
  if (supported) {
    return [...CODEX_REASONING_LEVELS, CODEX_MAX_REASONING_LEVEL].filter(level =>
      supported.includes(level.effort)
    );
  }
  const levels = CODEX_REASONING_LEVELS.map(level => ({ ...level }));
  const efforts = resolveModelMeta(slug).openaiChat?.validReasoningEfforts;
  if (efforts?.includes("max")) {
    levels.push({ ...CODEX_MAX_REASONING_LEVEL });
  }
  return levels;
}

/** Minimal Codex catalog entry fields required for /model listing. */
function catalogEntryTemplate(
  model: CodexCatalogModelRef,
  priority: number,
  vision: CodexCatalogVision,
  profile?: ModelProfile
): object {
  const { slug, displayName } = model;
  const id = model.identity?.modelId ?? slug;
  const base = profile?.global ?? defaultModelCapabilities(id);
  const meta = { ...base, ...profile?.codex };
  const capabilities = resolveModelCapabilities(
    id,
    model.connection ?? modelConnection({ providerType: model.protocol }),
    base,
    profile?.codex,
    vision.inherit ? undefined : codexModelSupportsVision(slug, vision)
  );
  const budget = codexBudget(meta);
  /* eslint-disable @typescript-eslint/naming-convention -- Codex catalog JSON uses snake_case */
  return {
    slug,
    display_name: displayName,
    description: displayName,
    base_instructions: BASE_INSTRUCTIONS,
    default_reasoning_level: capabilities.reasoning ? "high" : null,
    supported_reasoning_levels: capabilities.reasoning
      ? codexReasoningLevelsForSlug(id, capabilities.codexEfforts)
      : [],
    shell_type: "shell_command",
    visibility: "list",
    supported_in_api: true,
    priority: 1000 + priority,
    // Older Codex gates the whole `reasoning` object (including effort) on this flag.
    // `default_reasoning_summary: none` still omits `reasoning.summary` on the wire.
    supports_reasoning_summaries: capabilities.reasoning,
    default_reasoning_summary: "none",
    support_verbosity: false,
    supports_parallel_tool_calls: capabilities.allowParallel,
    supports_image_detail_original: false,
    context_window: meta.contextWindow,
    max_context_window: meta.contextWindow,
    effective_context_window_percent: budget.percent,
    auto_compact_token_limit: budget.autoCompact,
    experimental_supported_tools: [],
    input_modalities: capabilities.image ? ["text", "image"] : ["text"],
    supports_search_tool: capabilities.toolSearch,
    truncation_policy: { mode: "tokens", limit: 10000 },
    additional_speed_tiers: [],
    service_tiers: [],
    availability_nux: null,
    upgrade: null,
  };
  /* eslint-enable @typescript-eslint/naming-convention */
}

function isWildcardPattern(pattern: string): boolean {
  return pattern.includes("*") || pattern.includes("?");
}

/**
 * Collect models for Codex catalog from the active provider.
 * Priority: customModelsList → exact modelMap patterns → fallbackModel.
 */
export function collectCodexModelsFromProvider(
  provider: Provider | null | undefined,
  fallbackModel?: string
): CodexCatalogModelRef[] {
  const seen = new Set<string>();
  const out: CodexCatalogModelRef[] = [];

  const push = (slug: string, displayName: string, protocol?: ProviderType) => {
    const s = slug.trim();
    if (!s || seen.has(s)) {
      return;
    }
    seen.add(s);
    const d = displayName.trim() || s;
    const identity = provider
      ? {
          providerId: provider.id,
          modelId: mappedModelId(s, provider, false) || s,
        }
      : undefined;
    out.push({
      slug: s,
      displayName: d,
      protocol,
      identity,
      connection: provider ? modelConnection(provider) : undefined,
    });
  };

  const protocol = provider?.providerType;

  if (provider?.customModelsList && provider.customModelsList.length > 0) {
    for (const parsed of collectParsedCustomModelsDeduped(provider.customModelsList)) {
      push(parsed.id, parsed.displayName, protocol);
    }
  } else if (provider?.modelMap && provider.modelMappingEnabled !== false) {
    for (const entry of provider.modelMap) {
      const pattern = entry.pattern?.trim() ?? "";
      if (!pattern || isWildcardPattern(pattern)) {
        continue;
      }
      push(pattern, pattern, protocol);
    }
  }

  const fallback = fallbackModel?.trim();
  if (fallback) {
    push(fallback, fallback);
  }

  return out;
}

/**
 * When smart routing is the active route, Codex should list those models, not the
 * selected provider. Slugs are `providerId:model` so a bare name is not ambiguous.
 */
export function collectCodexModelsFromSmartRouting(
  entries: readonly SmartRoutingCatalogEntry[],
  fallbackModel?: string,
  options?: { includeProviderPrefix?: boolean; providers?: Record<string, Provider> }
): CodexCatalogModelRef[] {
  const seen = new Set<string>();
  const out: CodexCatalogModelRef[] = [];

  const push = (
    slug: string,
    displayName: string,
    identity: ModelIdentity,
    protocol?: ProviderType
  ) => {
    const s = slug.trim();
    if (!s || seen.has(s)) {
      return;
    }
    seen.add(s);
    const provider = options?.providers?.[identity.providerId];
    const actual = provider
      ? { ...identity, modelId: mappedModelId(identity.modelId, provider, false) }
      : identity;
    out.push({
      slug: s,
      displayName: displayName.trim() || s,
      protocol: protocol ?? provider?.providerType,
      identity: actual,
      connection: provider ? modelConnection(provider) : undefined,
    });
  };

  for (const entry of entries) {
    push(
      entry.publicId,
      buildSmartRoutingModelDisplayName(entry, {
        includeProviderPrefix: options?.includeProviderPrefix,
      }),
      { providerId: entry.providerId, modelId: entry.upstreamModelId },
      entry.protocol
    );
  }

  const fallback = fallbackModel?.trim();
  if (fallback) {
    const target = entries.find(
      m => m.aliasHash === fallback || m.legacyAlias === fallback || m.upstreamModelId === fallback
    );
    push(
      fallback,
      fallback,
      target
        ? { providerId: target.providerId, modelId: target.upstreamModelId }
        : smartModelIdentity(fallback),
      target?.protocol
    );
  }

  return out;
}

export function codexModelSupportsVision(slug: string, vision: CodexCatalogVision): boolean {
  return vision.all || vision.modelIds.includes(slug);
}

export function applyCodexCatalogExclusions(
  models: readonly CodexCatalogModelRef[],
  exclude: CodexCatalogExclude = DEFAULT_CODEX_CATALOG_EXCLUDE
): CodexCatalogModelRef[] {
  const protocols = new Set(exclude.protocols);
  const ids = new Set(exclude.modelIds);
  return models.filter(model => {
    if (ids.has(model.slug)) {
      return false;
    }
    return !(model.protocol && protocols.has(model.protocol));
  });
}

/**
 * Codex falls back to the lowest-priority catalog model for background work
 * (thread titles, automations) when its built-in model slug is not listed.
 */
export function applyCodexCatalogPrimaryModel(
  models: readonly CodexCatalogModelRef[],
  primaryModelId: string | undefined
): CodexCatalogModelRef[] {
  const id = primaryModelId?.trim();
  const index = id ? models.findIndex(m => m.slug === id) : -1;
  if (index <= 0) {
    return [...models];
  }
  return [models[index], ...models.slice(0, index), ...models.slice(index + 1)];
}

/* eslint-disable @typescript-eslint/naming-convention -- Codex catalog JSON uses snake_case */
interface CodexCatalogFile {
  catalog_schema_version: number;
  vision_inherit: boolean;
  vision_all: boolean;
  vision_model_ids: string[];
  exclude_protocols: ProviderType[];
  exclude_model_ids: string[];
  primary_model_id?: string;
  models: object[];
}
/* eslint-enable @typescript-eslint/naming-convention */

/* eslint-disable @typescript-eslint/naming-convention -- Codex catalog JSON uses snake_case */
export function buildCodexModelCatalogJson(
  models: CodexCatalogModelRef[],
  vision: CodexCatalogVision = DEFAULT_CODEX_CATALOG_VISION,
  exclude: CodexCatalogExclude = DEFAULT_CODEX_CATALOG_EXCLUDE,
  primaryModelId?: string,
  profiles?: ReadonlyMap<string, ModelProfile>
): CodexCatalogFile {
  const primary = primaryModelId?.trim() || undefined;
  const included = applyCodexCatalogPrimaryModel(
    applyCodexCatalogExclusions(models, exclude),
    primary
  );
  return {
    catalog_schema_version: CCRELAY_CODEX_CATALOG_SCHEMA_VERSION,
    vision_inherit: vision.inherit === true,
    vision_all: vision.all,
    vision_model_ids: vision.all ? [] : vision.modelIds,
    exclude_protocols: exclude.protocols,
    exclude_model_ids: exclude.modelIds,
    ...(primary ? { primary_model_id: primary } : {}),
    models: included.map((m, i) =>
      catalogEntryTemplate(
        m,
        i,
        vision,
        m.identity ? profiles?.get(modelKey(m.identity)) : undefined
      )
    ),
  };
}
/* eslint-enable @typescript-eslint/naming-convention */

/** Version stamped in the CCRelay catalog file, or null when the file is missing or unreadable. 0 means an older file with no stamp. */
export function readCodexCatalogSchemaVersion(codexDir: string = codexConfigDir()): number | null {
  const catalogPath = codexModelCatalogPath(codexDir);
  if (!fs.existsSync(catalogPath)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(catalogPath, "utf-8")) as Partial<CodexCatalogFile>;
    return typeof parsed.catalog_schema_version === "number" ? parsed.catalog_schema_version : 0;
  } catch {
    return 0;
  }
}

export function readCodexCatalogVision(codexDir: string = codexConfigDir()): CodexCatalogVision {
  const catalogPath = codexModelCatalogPath(codexDir);
  if (!fs.existsSync(catalogPath)) {
    return { ...DEFAULT_CODEX_CATALOG_VISION };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(catalogPath, "utf-8")) as Partial<CodexCatalogFile>;
    // Before v5, all=true was the blanket default. Preserve explicit selection lists.
    if (
      parsed.vision_inherit ||
      (parsed.vision_inherit === undefined && parsed.vision_all !== false)
    ) {
      return { ...DEFAULT_CODEX_CATALOG_VISION };
    }
    if (parsed.vision_all === false) {
      const modelIds = Array.isArray(parsed.vision_model_ids)
        ? parsed.vision_model_ids.filter(
            (id): id is string => typeof id === "string" && id.trim() !== ""
          )
        : [];
      return { inherit: false, all: false, modelIds };
    }
    return { inherit: false, all: true, modelIds: [] };
  } catch {
    return { ...DEFAULT_CODEX_CATALOG_VISION };
  }
}

function isProviderType(value: string): value is ProviderType {
  return (CODEX_PROTOCOLS as readonly string[]).includes(value);
}

export function readCodexCatalogExclude(codexDir: string = codexConfigDir()): CodexCatalogExclude {
  const catalogPath = codexModelCatalogPath(codexDir);
  if (!fs.existsSync(catalogPath)) {
    return { protocols: [], modelIds: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(catalogPath, "utf-8")) as Partial<CodexCatalogFile>;
    const protocols = Array.isArray(parsed.exclude_protocols)
      ? parsed.exclude_protocols.filter(isProviderType)
      : [];
    const modelIds = Array.isArray(parsed.exclude_model_ids)
      ? parsed.exclude_model_ids.filter(
          (id): id is string => typeof id === "string" && id.trim() !== ""
        )
      : [];
    return { protocols, modelIds };
  } catch {
    return { protocols: [], modelIds: [] };
  }
}

/** Model pinned to the top of the Codex catalog, or undefined when none is set. */
export function readCodexCatalogPrimaryModel(
  codexDir: string = codexConfigDir()
): string | undefined {
  const catalogPath = codexModelCatalogPath(codexDir);
  if (!fs.existsSync(catalogPath)) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(catalogPath, "utf-8")) as Partial<CodexCatalogFile>;
    const id = typeof parsed.primary_model_id === "string" ? parsed.primary_model_id.trim() : "";
    return id || undefined;
  } catch {
    return undefined;
  }
}

export function codexConfigDir(): string {
  return path.join(os.homedir(), ".codex");
}

export function codexModelCatalogPath(codexDir: string = codexConfigDir()): string {
  return path.join(codexDir, CCRELAY_CODEX_MODEL_CATALOG_FILENAME);
}

/**
 * Omitted vision, exclude, or primaryModelId keep the values already in the file.
 * Pass an empty primaryModelId to clear the pinned model.
 */
export function writeCodexModelCatalog(
  models: CodexCatalogModelRef[],
  codexDir: string = codexConfigDir(),
  vision?: CodexCatalogVision,
  exclude?: CodexCatalogExclude,
  primaryModelId?: string,
  profileFile = codexDir === codexConfigDir()
    ? modelProfilesPath()
    : path.join(codexDir, "model-meta.json")
): string {
  if (!fs.existsSync(codexDir)) {
    fs.mkdirSync(codexDir, { recursive: true });
  }
  const catalogPath = codexModelCatalogPath(codexDir);
  const resolvedVision = vision ?? readCodexCatalogVision(codexDir);
  const resolvedExclude = exclude ?? readCodexCatalogExclude(codexDir);
  const resolvedPrimary = primaryModelId ?? readCodexCatalogPrimaryModel(codexDir);
  const profiles = loadModelProfiles(
    models.flatMap(m => (m.identity ? [m.identity] : [])),
    profileFile
  );
  const body = buildCodexModelCatalogJson(
    models,
    resolvedVision,
    resolvedExclude,
    resolvedPrimary,
    profiles
  );
  if (!body.models.length) {
    throw new Error("Codex requires at least one included model");
  }
  writeJsonAtomically(catalogPath, body);
  return catalogPath;
}

/** Delete only the CCRelay-owned catalog file. */
export function removeCodexModelCatalog(codexDir: string = codexConfigDir()): void {
  const catalogPath = codexModelCatalogPath(codexDir);
  if (fs.existsSync(catalogPath)) {
    fs.unlinkSync(catalogPath);
  }
}

export function isCcrelayCatalogPointer(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  const base = path.basename(value.trim().replace(/^["']|["']$/g, ""));
  return base === CCRELAY_CODEX_MODEL_CATALOG_FILENAME;
}

export function isCodexPointingAtCcrelay(tomlContent: string): boolean {
  return readTopLevelTomlString(tomlContent, "model_provider") === "ccrelay";
}

/**
 * Ensure top-level model_catalog_json points at the CCRelay catalog filename.
 * Inserts after model_provider when missing; replaces when present.
 */
export function ensureCodexModelCatalogJsonField(tomlContent: string): string {
  const line = `model_catalog_json = "${CCRELAY_CODEX_MODEL_CATALOG_FILENAME}"`;
  const lines = tomlContent.split(/\r?\n/);
  let found = false;
  const out = lines.map(l => {
    if (/^\s*model_catalog_json\s*=/.test(l)) {
      found = true;
      return line;
    }
    return l;
  });
  if (!found) {
    const providerIdx = out.findIndex(l => /^\s*model_provider\s*=/.test(l));
    if (providerIdx >= 0) {
      out.splice(providerIdx + 1, 0, line);
    } else {
      const firstSection = out.findIndex(l => /^\s*\[/.test(l));
      if (firstSection >= 0) {
        out.splice(firstSection, 0, line, "");
      } else {
        out.push(line);
      }
    }
  }
  return out.join("\n");
}

/** Remove model_catalog_json only when it points at the CCRelay-owned filename. */
export function removeOwnedCodexModelCatalogJsonField(tomlContent: string): string {
  const lines = tomlContent.split(/\r?\n/);
  return lines
    .filter(l => {
      const m = l.match(/^\s*model_catalog_json\s*=\s*(.+?)\s*$/);
      if (!m) {
        return true;
      }
      let val = m[1].trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      return !isCcrelayCatalogPointer(val);
    })
    .join("\n");
}

export function catalogFileExists(codexDir: string = codexConfigDir()): boolean {
  return fs.existsSync(codexModelCatalogPath(codexDir));
}

/**
 * If ~/.codex/config.toml already uses model_provider = ccrelay, rewrite the
 * catalog from the given provider. Leaves unrelated TOML keys (including model) alone.
 */
export function syncCodexCatalogIfConfigured(
  provider: Provider | null | undefined,
  options?: {
    fallbackModel?: string;
    codexDir?: string;
    configPath?: string;
    models?: CodexCatalogModelRef[];
  }
): boolean {
  const codexDir = options?.codexDir ?? codexConfigDir();
  const configPath = options?.configPath ?? path.join(codexDir, "config.toml");
  if (!fs.existsSync(configPath)) {
    return false;
  }
  let raw: string;
  try {
    raw = fs.readFileSync(configPath, "utf-8");
  } catch {
    return false;
  }
  if (!isCodexPointingAtCcrelay(raw)) {
    return false;
  }
  const fallback =
    options?.fallbackModel?.trim() || readTopLevelTomlString(raw, "model")?.trim() || undefined;
  let models = options?.models ?? collectCodexModelsFromProvider(provider, fallback);
  if (options?.models && fallback && !models.some(m => m.slug === fallback)) {
    const identity = smartModelIdentity(fallback);
    const source =
      models.find(m => m.identity?.modelId === fallback) ??
      models.find(m => m.identity?.providerId === identity.providerId);
    models = [
      ...models,
      {
        slug: fallback,
        displayName: fallback,
        identity: source?.identity?.modelId === fallback ? source.identity : identity,
        protocol: source?.protocol,
        connection: source?.connection,
      },
    ];
  }
  if (models.length === 0) {
    return false;
  }
  writeCodexModelCatalog(models, codexDir);
  const updated = ensureCodexModelCatalogJsonField(raw);
  if (updated !== raw) {
    fs.writeFileSync(configPath, updated, "utf-8");
  }
  return true;
}
