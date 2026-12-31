import { describe, expect, it } from "vitest";
import {
  buildCodexModelCatalogJson,
  collectCodexModelsFromProvider,
} from "@/api/codexModelCatalog";
import { defaultModelCapabilities } from "@/converter/model-meta/profiles";
import { resolveModelMeta } from "@/converter/model-meta/registry";
import { modelConnection, resolveModelCapabilities } from "@/converter/model-meta/toolCapabilities";
import {
  generateProviders,
  initSelections,
} from "../../../web/src/features/providers/wizard/engine";
import {
  defaultModelIdsAsText,
  getPresetById,
  PARTNER_PRESETS,
} from "../../../web/src/features/providers/wizard/presets";

function fromWizard(brand: string, selections: Record<string, string | boolean> = {}) {
  const preset = getPresetById(brand)!;
  return generateProviders(preset, {
    selections: { ...initSelections(preset), ...selections },
    apiKey: "test-key",
    userBaseUrl: preset.requireUserBaseUrl ? "https://example.org/v1" : undefined,
    modelIds: defaultModelIdsAsText(preset).split("\n"),
    claudeSupport: true,
    useCustomModels: preset.defaultCustomModels,
  });
}

describe("partner model presets", () => {
  it.each([
    ["glm", "glm-5.4", 1048576],
    ["xiaomi", "mimo-v2.6-pro", 1048576],
    ["azure-openai", "gpt-6.3-astra", 1050000],
    ["xai", "grok-4.7", 500000],
    ["minimax", "MiniMax-M4", 1000000],
    ["gemini-openai", "gemini-helium", 1048576],
    ["gemini-vertex", "gemini-3.8-flash", 1048576],
    ["deepseek", "deepseek-flash", 1048576],
    ["longcat", "LongCat-2.5", 1048576],
  ] as const)(
    "%s: test model, fallback, context and tool support agree",
    (brand, first, contextWindow) => {
      const preset = getPresetById(brand)!;
      const ids = preset.defaultModelIds.map(line => line.split(";")[0]);
      const optional = preset.optionalModels?.map(m => m.id) ?? [];
      expect(ids[0]).toBe(first);
      expect(new Set([...ids, ...optional]).size).toBe(ids.length + optional.length);
      for (const provider of fromWizard(brand)) {
        expect(provider.customModelsList?.map(line => line.split(";")[0])).toEqual(ids);
        expect(provider.modelMap?.find(rule => rule.pattern === "claude-*")?.model).toBe(first);
        expect(provider.name).not.toContain("--");
        for (const id of [...ids, ...optional]) {
          const profile = defaultModelCapabilities(id);
          expect(profile.contextWindow, id).toBe(
            id.startsWith("glm-5.3") || id === "grok-4.3" ? 1000000 : contextWindow
          );
          expect(profile.reasoning, id).toBe(true);
          expect(resolveModelMeta(id).vision.enabled, id).toBe(profile.image);
          const caps = resolveModelCapabilities(id, modelConnection(provider), profile);
          expect(caps.tools, id).toBe(true);
          expect(caps.toolSearch, id).toBe(false);
        }
      }
    }
  );

  it("creates one xAI endpoint with native Chat and Responses and model-specific reasoning levels", () => {
    const providers = fromWizard("xai");
    expect(providers).toHaveLength(1);
    const [provider] = providers;
    expect(provider).toMatchObject({
      id: "xai-grok",
      name: "xAI Grok",
      providerType: "openai",
      baseUrl: "https://api.grok.com/v1",
      authHeader: "authorization",
    });
    const connection = modelConnection(provider);
    expect(connection).toMatchObject({ platform: "xai", wire: "responses" });
    const refs = collectCodexModelsFromProvider({ ...provider, enabled: true });
    const models = buildCodexModelCatalogJson(refs).models;
    expect(refs.map(m => m.slug)).toEqual(["grok-4.7", "grok-4.6", "grok-4.5", "grok-4.3"]);
    for (const model of models) {
      expect(model).toHaveProperty("supports_parallel_tool_calls", true);
    }
    expect(models[2]).toMatchObject({
      // eslint-disable-next-line @typescript-eslint/naming-convention
      supported_reasoning_levels: [{ effort: "low" }, { effort: "medium" }, { effort: "high" }],
    });
    expect(models[3]).toMatchObject({
      // eslint-disable-next-line @typescript-eslint/naming-convention
      supported_reasoning_levels: [{ effort: "low" }, { effort: "medium" }],
    });
    const base = defaultModelCapabilities("grok-4.7");
    expect(
      resolveModelCapabilities("grok-4.7", { ...connection, wire: "chat" }, base).parallelTools
    ).toBe(true);
    expect(
      resolveModelCapabilities(
        "grok-4.7",
        modelConnection({ baseUrl: "https://example.org/v1" }),
        base
      ).parallelTools
    ).toBeNull();
  });

  it.each([
    ["intl", "api.z.ai"],
    ["cn", "open.bigmodel.cn"],
  ])("adds a separate GLM Responses endpoint for %s only on request", (region, host) => {
    const [messages, chat, responses] = fromWizard("glm", { region, plan: true, responses: true });
    expect(messages.baseUrl).toBe(`https://${host}/api/anthropic`);
    expect(chat.baseUrl).toBe(`https://${host}/api/coding/paas/v4`);
    expect(responses).toMatchObject({
      providerType: "openai_responses",
      baseUrl: `https://${host}/api/v1`,
      id: `glm-${region}-responses`,
    });
    expect(responses.customModelsList?.[0]).not.toBe(chat.customModelsList?.[0]);
    const refs = collectCodexModelsFromProvider({ ...responses, enabled: true });
    expect(buildCodexModelCatalogJson(refs).models[0]).toMatchObject({
      slug: "glm-5.4",
      // eslint-disable-next-line @typescript-eslint/naming-convention
      supports_parallel_tool_calls: true,
      // eslint-disable-next-line @typescript-eslint/naming-convention
      supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }, { effort: "max" }],
    });
  });

  it("uses the official DeepSeek Flash alias, not the version in its display name", () => {
    expect(defaultModelIdsAsText(getPresetById("deepseek")!)).toBe(
      "deepseek-flash;DeepSeek V4.1 Flash\ndeepseek-v4-pro;DeepSeek V4 Pro"
    );
    expect(defaultModelCapabilities("deepseek-flash").image).toBe(true);
    expect(defaultModelCapabilities("deepseek-v4-pro").image).toBe(false);
  });

  it.each([
    ["deepseek", {}, "https://api.deepseek.com"],
    ["longcat", {}, "https://api.longcat.chat/openai/v1"],
    ["minimax", { region: "cn" }, "https://api.minimax.cn/v1"],
    ["minimax", { region: "intl" }, "https://api.minimax.io/v1"],
    ["xiaomi", { tokenPlan: true, region: "cn" }, "https://token-plan-cn.xiaomimimo.com/v1"],
    ["xiaomi", { tokenPlan: true, region: "intl" }, "https://token-plan-sgp.xiaomimimo.com/v1"],
    ["xiaomi", { tokenPlan: true, region: "eu" }, "https://token-plan-ams.xiaomimimo.com/v1"],
    ["xiaomi", { tokenPlan: false, region: "eu" }, "https://api.xiaomimimo.com/v1"],
  ] as const)("%s uses a shared Chat and Responses base %j", (brand, selections, url) => {
    const [openai, anthropic] = fromWizard(brand, selections);
    expect(openai.providerType).toBe("openai");
    expect(openai.baseUrl).toBe(url);
    expect(anthropic.providerType).toBe("anthropic");
    expect(anthropic.baseUrl).toBe(`${new URL(url).origin}/anthropic`);
  });

  it("does not assume arbitrary gateways have the official API capabilities", () => {
    const model = "MiniMax-M4";
    const base = defaultModelCapabilities(model);
    for (const host of ["api.minimax.cn", "api.minimaxi.com", "api.minimax.io"]) {
      const connection = modelConnection({ providerType: "openai", baseUrl: `https://${host}/v1` });
      expect(resolveModelCapabilities(model, connection, base).parallelTools).toBe(true);
      expect(resolveModelCapabilities("MiniMax-M4-Highspeed", connection, base).allowParallel).toBe(
        false
      );
    }
    expect(
      resolveModelCapabilities(model, modelConnection({ baseUrl: "https://example.org/v1" }), base)
        .parallelTools
    ).toBeNull();
  });

  it("uses discovered model IDs for Astraflow", () => {
    expect(PARTNER_PRESETS.filter(p => !p.defaultCustomModels).map(p => p.id)).toEqual([
      "astraflow",
    ]);
    expect(fromWizard("astraflow")[0].baseUrl).toBe("https://api.umodelverse.ai/v1");
    expect(fromWizard("astraflow", { region: "cn" })[0].baseUrl).toBe(
      "https://api.modelverse.cn/v1"
    );
  });
});
