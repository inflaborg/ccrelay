import type { ModelConnection, ToolScope } from "./toolCapabilities";
import presets from "./profile-presets.json";
import { resolveModelMeta } from "./registry";

export interface ModelIdentity {
  providerId: string;
  modelId: string;
}

export interface ModelCapabilities {
  contextWindow: number;
  /** null means no separate input limit is known. */
  maxInputTokens: number | null;
  image: boolean;
  reasoning: boolean;
  tools: ToolScope;
  parallelTools: ToolScope;
}

export type CodexOverrides = Partial<Omit<ModelCapabilities, "tools" | "parallelTools">> & {
  tools?: boolean;
  parallelTools?: boolean;
  /** Codex tool discovery (tool_search), independent of web search. Off unless opted in. */
  toolSearch?: boolean;
  autoCompactTokenLimit?: number;
};
export interface ModelProfile extends ModelIdentity {
  global: ModelCapabilities;
  codex: CodexOverrides;
}

export interface ModelProfilesResponse {
  profiles: ModelProfile[];
  connections: Record<string, ModelConnection>;
  routes: (ModelIdentity & { slug: string })[];
  providerId?: string;
  toml: { contextWindow?: number; autoCompactTokenLimit?: number };
}

export function modelKey({ providerId, modelId }: ModelIdentity): string {
  return JSON.stringify([providerId, modelId]);
}

export function smartModelIdentity(slug: string): ModelIdentity {
  const split = slug.indexOf(":");
  return split > 0 && split < slug.length - 1
    ? { providerId: slug.slice(0, split), modelId: slug.slice(split + 1) }
    : { providerId: "smart-routing", modelId: slug };
}

/** Offline bootstrap only. Persisted profiles, not these presets, drive the catalog.
 * See docs/codex-model-catalog.md for sources and token accounting. */
const defaults = new Map<string, ModelCapabilities>();
for (const { models, ...limits } of presets) {
  for (const model of models) {
    defaults.set(model, { ...limits, tools: "auto", parallelTools: "auto" });
  }
}

export function defaultModelCapabilities(id: string): ModelCapabilities {
  const name = smartModelIdentity(id.trim().toLowerCase())
    .modelId.split("/")
    .pop()!
    .replace(/-20\d\d-?\d\d-?\d\d$/, "")
    .replace(/^(claude-\w+-\d)\.(\d)/, "$1-$2");
  const preset = defaults.get(name) ?? defaults.get(name.replace(/-latest$/, ""));
  if (preset) {
    return { ...preset };
  }
  const meta = resolveModelMeta(name);
  return {
    contextWindow: 128_000,
    maxInputTokens: null,
    image: meta.vision.enabled,
    reasoning: meta.reasoning.enabled,
    tools: "auto",
    parallelTools: "auto",
  };
}

/** Codex has no max_input_tokens field. Keep its integer effective percentage
 * within the input ceiling and leave headroom for the next turn. */
export function codexBudget(
  meta: Pick<ModelCapabilities, "contextWindow" | "maxInputTokens"> & {
    autoCompactTokenLimit?: number;
  },
  toml: ModelProfilesResponse["toml"] = {}
) {
  const total = meta.contextWindow;
  const input = Math.min(total, meta.maxInputTokens ?? total);
  const percent = Math.min(95, Math.floor((input * 100) / total));
  const contextWindow = Math.min(total, toml.contextWindow ?? total);
  const effective = Math.floor((contextWindow * percent) / 100);
  const catalogLimit = Math.min(
    Math.floor((total * percent) / 100),
    meta.autoCompactTokenLimit ?? Math.floor((input * 9) / 10)
  );
  // In the default total scope, hitting usable context forces compaction even
  // if a higher TOML threshold would otherwise delay it.
  const autoCompact = Math.min(
    effective,
    Math.floor((contextWindow * 9) / 10),
    toml.autoCompactTokenLimit ?? catalogLimit
  );
  return { contextWindow, percent, effective, autoCompact };
}
