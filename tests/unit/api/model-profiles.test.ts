import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, it, expect, vi } from "vitest";
import { loadModelProfiles, profileUpdate } from "@/config/modelProfiles";
import { codexBudget, defaultModelCapabilities, modelKey } from "@/converter/model-meta/profiles";
import { refreshModelProfiles } from "@/api/clientConfig";
import {
  buildCodexModelCatalogJson,
  collectCodexModelsFromProvider,
  collectCodexModelsFromSmartRouting,
  writeCodexModelCatalog,
  readCodexCatalogVision,
  codexModelCatalogPath,
} from "@/api/codexModelCatalog";
import type { ProxyServer } from "@/server/handler";
import type { Provider } from "@/types";

/* eslint-disable @typescript-eslint/naming-convention -- Codex catalog fields use snake_case */
function readModels(file: string) {
  return (JSON.parse(fs.readFileSync(file, "utf8")) as { models: unknown[] }).models;
}
const identity = { providerId: "llm-router-dev", modelId: "gpt-6.3-astra" };
const other = { ...identity, providerId: "other" };
const base = defaultModelCapabilities(identity.modelId);
const smart = collectCodexModelsFromSmartRouting(
  [identity, other].map(({ providerId, modelId }) => ({
    providerId,
    upstreamModelId: modelId,
    publicId: `${providerId}:${modelId}`,
    displayName: "Astra",
    aliasHash: "claude-12345678",
    protocol: "openai",
    source: "custom",
    fetchedAt: 0,
  }))
);
let dir: string;
function temp() {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-profiles-"));
  return path.join(dir, "model-meta.json");
}
afterEach(() => {
  vi.unstubAllEnvs();
  if (dir) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("model budgets", () => {
  it.each([
    ["llm-router-dev:gpt-6.3-astra", 1050000],
    ["openai/gpt-6-sol", 1050000],
    ["gpt-6-luna", 1050000],
    ["gpt-5.4-2026-03-05", 1050000],
    ["gpt-5.4-mini", 400000],
    ["gpt-5.3-codex", 400000],
    ["gpt-4.1", 1047576],
    ["glm-5.4", 1000000],
    ["glm-5.1", 202752],
    ["grok-4.7", 500000],
    ["grok-4.6", 500000],
    ["claude-sonnet-4-6", 1000000],
    ["claude-haiku-4-5-20251001", 200000],
    ["gemini-3.1-pro-preview", 1048576],
    ["deepseek-v4-pro", 1048576],
    ["kimi-k2.6", 262144],
    ["my-private-model", 128000],
  ])("seeds %s", (id, tokens) => expect(defaultModelCapabilities(id).contextWindow).toBe(tokens));
  it("uses independent input headroom and compaction limits, including TOML priority", () => {
    expect(codexBudget(base)).toEqual({
      contextWindow: 1050000,
      percent: 87,
      effective: 913500,
      autoCompact: 829800,
    });
    expect(
      codexBudget({ ...base, autoCompactTokenLimit: 800000 }, { contextWindow: 128000 })
    ).toMatchObject({ effective: 111360, autoCompact: 111360 });
    expect(
      codexBudget(base, { contextWindow: 2000000, autoCompactTokenLimit: 180000 })
    ).toMatchObject({ contextWindow: 1050000, autoCompact: 180000 });
    expect(codexBudget(base, { autoCompactTokenLimit: 940000 }).autoCompact).toBe(913500);
    expect(codexBudget(defaultModelCapabilities("custom"))).toMatchObject({
      effective: 121600,
      autoCompact: 115200,
    });
  });
});

describe("Codex tool search", () => {
  it("requires an explicit per-provider opt-in and clears it on reset", () => {
    const file = temp();
    const generate = () => readModels(writeCodexModelCatalog(smart, dir));
    const off = { supports_search_tool: false };
    expect(generate()).toMatchObject([off, off]);
    const update = profileUpdate.parse({
      ...identity,
      scope: "codex",
      values: { toolSearch: true },
    });
    loadModelProfiles([], file, update);
    expect(generate()).toMatchObject([{ supports_search_tool: true }, off]);
    expect(loadModelProfiles([], file).get(modelKey(identity))?.global).toEqual(base);
    loadModelProfiles([], file, { ...identity, scope: "codex", values: {} });
    expect(generate()).toMatchObject([off, off]);
  });
  it("does not accept tool search as a shared setting or a string", () => {
    expect(
      profileUpdate.safeParse({
        ...identity,
        scope: "global",
        values: { ...base, toolSearch: true },
      }).success
    ).toBe(false);
    expect(
      profileUpdate.safeParse({ ...identity, scope: "codex", values: { toolSearch: "false" } })
        .success
    ).toBe(false);
  });
  it("suspends the saved preference on incompatible wires and when tools are disabled", () => {
    const file = temp();
    const generate = (providerType: Provider["providerType"]) => {
      const refs = collectCodexModelsFromProvider({
        id: identity.providerId,
        providerType,
        customModelsList: [identity.modelId],
      } as Provider);
      return readModels(writeCodexModelCatalog(refs, dir))[0];
    };
    loadModelProfiles([], file, { ...identity, scope: "codex", values: { toolSearch: true } });
    expect(generate("openai_chat")).toMatchObject({ supports_search_tool: false });
    expect(generate("anthropic")).toMatchObject({ supports_search_tool: false });
    expect(generate("openai_responses")).toMatchObject({ supports_search_tool: true });
    loadModelProfiles([], file, {
      ...identity,
      scope: "codex",
      values: { toolSearch: true, tools: false },
    });
    expect(generate("openai")).toMatchObject({ supports_search_tool: false });
  });
});

describe("editable model profiles", () => {
  it("bootstraps missing models without overwriting edits, isolates providers and resets sparse overrides", () => {
    const file = temp();
    writeCodexModelCatalog(smart, dir);
    const saved = loadModelProfiles([], file);
    expect(saved.size).toBe(2);
    expect(saved.get(modelKey(identity))?.global).toEqual(base);
    loadModelProfiles([], file, {
      ...identity,
      scope: "codex",
      values: { image: false, autoCompactTokenLimit: 150000 },
    });
    const updated = loadModelProfiles([other, { ...identity, modelId: "another" }], file, {
      ...identity,
      scope: "global",
      values: {
        ...base,
        contextWindow: 600000,
        maxInputTokens: null,
        parallelTools: true,
        reasoning: false,
      },
    });
    expect(updated.size).toBe(3);
    const [a, b] = buildCodexModelCatalogJson(
      smart,
      undefined,
      undefined,
      undefined,
      updated
    ).models;
    expect(a).toMatchObject({
      slug: "llm-router-dev:gpt-6.3-astra",
      context_window: 600000,
      max_context_window: 600000,
      auto_compact_token_limit: 150000,
      supports_parallel_tool_calls: true,
      default_reasoning_level: null,
      supported_reasoning_levels: [],
      input_modalities: ["text"],
    });
    expect(b).toMatchObject({
      context_window: 1050000,
      max_context_window: 1050000,
      auto_compact_token_limit: 829800,
      effective_context_window_percent: 87,
      input_modalities: ["text", "image"],
    });
    loadModelProfiles([], file, { ...identity, scope: "codex", values: {} });
    writeCodexModelCatalog(smart, dir);
    expect(readModels(codexModelCatalogPath(dir))[0]).toMatchObject({
      context_window: 600000,
      auto_compact_token_limit: 540000,
      input_modalities: ["text", "image"],
    });
  });
  it("distinguishes the old blanket default from explicitly enabling all images", () => {
    temp();
    fs.writeFileSync(codexModelCatalogPath(dir), JSON.stringify({ vision_all: true }));
    expect(readCodexCatalogVision(dir).inherit).toBe(true);
    const explicit = { inherit: false, all: true, modelIds: [] };
    writeCodexModelCatalog(smart, dir, explicit);
    expect(readCodexCatalogVision(dir)).toEqual(explicit);
  });
  it("uses the upstream identity, not the alias or display name", () => {
    const refs = collectCodexModelsFromProvider({
      id: identity.providerId,
      modelMap: [{ pattern: "alias", model: identity.modelId }],
    } as Provider);
    expect(refs[0].identity).toEqual(identity);
    expect(buildCodexModelCatalogJson(refs).models[0]).toMatchObject({
      slug: "alias",
      context_window: 1050000,
    });
  });
  it("rejects non-integers, unknown fields and corrupt files without overwriting them", () => {
    for (const values of [
      { contextWindow: 0 },
      { contextWindow: 1234.5 },
      { image: "false" },
      { foo: true },
      { autoCompactTokenLimit: -1 },
    ]) {
      expect(profileUpdate.safeParse({ ...identity, scope: "codex", values }).success).toBe(false);
    }
    const file = temp();
    fs.writeFileSync(file, "{broken");
    expect(() => loadModelProfiles([identity], file)).toThrow();
    expect(fs.readFileSync(file, "utf8")).toBe("{broken");
  });
  it("upgrades the owned catalog, keeping exclusions, vision choices, primary and TOML intact", async () => {
    temp();
    vi.stubEnv("HOME", dir);
    vi.stubEnv("USERPROFILE", dir);
    expect(os.homedir()).toBe(dir);
    const codexDir = path.join(dir, ".codex");
    fs.mkdirSync(codexDir);
    const toml =
      'model_provider = "ccrelay"\nmodel_catalog_json = "ccrelay-model-catalog.json"\nmodel_context_window = 256_000\n';
    const config = path.join(codexDir, "config.toml");
    fs.writeFileSync(config, toml);
    const file = codexModelCatalogPath(codexDir);
    fs.writeFileSync(
      file,
      JSON.stringify({
        catalog_schema_version: 4,
        vision_all: false,
        vision_model_ids: ["gpt-4o"],
        exclude_model_ids: ["hidden"],
        primary_model_id: identity.modelId,
      })
    );
    const provider = {
      id: identity.providerId,
      customModelsList: ["gpt-4o", "hidden", identity.modelId],
    };
    const server = {
      getModelCatalog: () => ({ isEnabled: () => false }),
      getConfig: () => ({ providers: { [provider.id]: provider } }),
      getRouter: () => ({ getCurrentProvider: () => provider }),
    } as unknown as ProxyServer;
    const data = await refreshModelProfiles(server, "startup");
    expect(readCodexCatalogVision(codexDir)).toEqual({
      inherit: false,
      all: false,
      modelIds: ["gpt-4o"],
    });
    expect(data.toml.contextWindow).toBe(256000);
    expect(readModels(file)).toMatchObject([
      { slug: identity.modelId, context_window: 1050000, input_modalities: ["text"] },
      { slug: "gpt-4o", input_modalities: ["text", "image"] },
    ]);
    await refreshModelProfiles(server, "save", {
      ...identity,
      scope: "codex",
      values: { contextWindow: 400000, image: true },
    });
    expect(readModels(file)[0]).toMatchObject({
      context_window: 400000,
      input_modalities: ["text", "image"],
    });
    expect(fs.readFileSync(config, "utf8")).toBe(toml);
    fs.writeFileSync(config, toml.replace("ccrelay-model-catalog", "custom"));
    fs.writeFileSync(file, "untouched");
    await refreshModelProfiles(server, "startup");
    expect(fs.readFileSync(file, "utf8")).toBe("untouched");
  });
});
