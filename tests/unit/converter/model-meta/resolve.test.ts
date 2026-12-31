/* eslint-disable @typescript-eslint/naming-convention -- family ids use kebab-case */
import { describe, expect, it } from "vitest";
import { resolveModelMeta, listModelFamilies } from "@/converter/model-meta/registry";
import { GLOBAL_UNKNOWN_MODEL_META } from "@/converter/model-meta/defaults";
import { GPT6_SERIES_MODEL_IDS, GPT6_SERIES_NEGATIVE_IDS } from "../../../helpers/gpt6-series";

describe("resolveModelMeta", () => {
  it("matches claude-haiku family with reasoning disabled", () => {
    const meta = resolveModelMeta("claude-haiku-4-5", { vendor: "anthropic" });
    expect(meta.id).toBe("claude-haiku");
    expect(meta.reasoning.supportsEffort).toBe(false);
    expect(meta.reasoning.supportsThinking).toBe(false);
    expect(meta.anthropic?.supportsSystemRoleInMessages).toBe(false);
    expect(meta.vision.enabled).toBe(true);
    expect(meta.input.modalities).toEqual(["text", "image"]);
  });

  it("matches claude-sonnet family with reasoning enabled", () => {
    const meta = resolveModelMeta("claude-sonnet-4-20250514", { vendor: "anthropic" });
    expect(meta.id).toBe("claude-sonnet");
    expect(meta.reasoning.supportsEffort).toBe(true);
    expect(meta.reasoning.supportsAdaptiveThinking).toBe(true);
    expect(meta.anthropic?.supportsSystemRoleInMessages).not.toBe(false);
    expect(meta.anthropic?.supportsContextManagement).toBe(false);
    expect(meta.anthropic?.supportsStructuredOutputs).toBe(false);
  });

  it("matches gpt-5 max_completion_tokens family", () => {
    const meta = resolveModelMeta("gpt-5.2", { vendor: "openai" });
    expect(meta.id).toBe("gpt-5");
    expect(meta.openaiChat?.usesMaxCompletionTokens).toBe(true);
  });

  it("matches the upstream model id in a smart-routing provider:model id", () => {
    for (const id of ["llm-router-dev:gpt-6-luna", "router:gpt-5.6-terra"]) {
      const meta = resolveModelMeta(id);
      expect(meta.input.modalities).toContain("image");
    }
    expect(resolveModelMeta("llm-router-dev:gpt-6-luna").id).toBe("gpt-6");
    expect(resolveModelMeta("router:gpt-5.6-terra").id).toBe("gpt-5.6");
  });

  it("matches the whole gpt-6 series and later majors as one family", () => {
    for (const id of GPT6_SERIES_MODEL_IDS) {
      const meta = resolveModelMeta(id, { vendor: "openai" });
      expect(meta.id, id).toBe("gpt-6");
      expect(meta.openaiChat?.usesMaxCompletionTokens, id).toBe(true);
      expect(meta.openaiChat?.preferResponses, id).toBe(true);
      expect(meta.openaiChat?.dropReasoningEffortWhenTools, id).toBeUndefined();
      expect(meta.openaiChat?.validReasoningEfforts, id).toEqual([
        "low",
        "medium",
        "high",
        "xhigh",
        "max",
      ]);
      expect(meta.openaiChat?.reasoningEffortAliases, id).toEqual({
        none: "low",
        minimal: "low",
      });
      expect(meta.reasoning.supportsReasoningEffort, id).toBe(true);
      expect(meta.input.modalities, id).toEqual(["text", "image"]);
    }
  });

  it("does not classify nearby gpt-5 or gpt-4 ids as gpt-6", () => {
    for (const { id, family } of GPT6_SERIES_NEGATIVE_IDS) {
      expect(resolveModelMeta(id, { vendor: "openai" }).id, id).toBe(family);
    }
  });

  it("keeps gpt-4 families off max_completion_tokens", () => {
    expect(resolveModelMeta("gpt-4o", { vendor: "openai" }).id).toBe("gpt-4o");
    expect(resolveModelMeta("gpt-4.1", { vendor: "openai" }).id).toBe("gpt-4");
    expect(
      resolveModelMeta("gpt-4o", { vendor: "openai" }).openaiChat?.usesMaxCompletionTokens
    ).toBe(false);
  });

  it("matches o-series via regex", () => {
    expect(resolveModelMeta("o3-mini", { vendor: "openai" }).id).toBe("o-series");
    expect(resolveModelMeta("o4-mini", { vendor: "openai" }).id).toBe("o-series");
  });

  it("matches gemini 2.5 flash disable thinking", () => {
    const meta = resolveModelMeta("gemini-2.5-flash", { vendor: "gemini" });
    expect(meta.gemini?.canDisableThinking).toBe(true);
    expect(meta.gemini?.is25Family).toBe(true);
  });

  it("matches gemini 2.5 pro without disable thinking", () => {
    const meta = resolveModelMeta("gemini-2.5-pro", { vendor: "gemini" });
    expect(meta.gemini?.canDisableThinking).toBe(false);
  });

  it("matches gemini 3+ without disable thinking", () => {
    const meta = resolveModelMeta("gemini-3-flash-preview", { vendor: "gemini" });
    expect(meta.id).toBe("gemini-3-plus");
    expect(meta.gemini?.canDisableThinking).toBe(false);
  });

  it("matches deepseek reasoner", () => {
    const meta = resolveModelMeta("deepseek-reasoner", { vendor: "deepseek" });
    expect(meta.deepseek?.isReasoner).toBe(true);
  });

  it("matches glm family for Anthropic-compatible upstream", () => {
    const meta = resolveModelMeta("glm-4.7");
    expect(meta.id).toBe("glm");
    expect(meta.reasoning.supportsAdaptiveThinking).toBe(false);
    expect(meta.reasoning.mapAdaptiveThinkingToEnabled).toBe(true);
    expect(meta.anthropic?.supportsSystemRoleInMessages).toBe(false);
    expect(meta.anthropic?.supportsDeferLoading).toBe(false);
    expect(meta.input.modalities).toEqual(["text"]);
  });

  it("matches glm-5.3-flash and later flash names as multimodal", () => {
    for (const id of ["glm-5.3-flash", "glm-5.10-flash", "glm-6-flash", "glm-10.1-flash"]) {
      const meta = resolveModelMeta(id);
      expect(meta.id).toBe("glm-flash");
      expect(meta.input.modalities).toEqual(["text", "image"]);
    }
    expect(resolveModelMeta("glm-5.2-flash").id).toBe("glm");
    expect(resolveModelMeta("glm-5.2-flash").input.modalities).toEqual(["text"]);
    expect(resolveModelMeta("router:glm-5.3-flash").input.modalities).toEqual(["text", "image"]);
    expect(resolveModelMeta("glm-intl-openai:glm-5.3-flash").id).toBe("glm-flash");
    expect(resolveModelMeta("glm-intl-openai:glm-5.3-flash").input.modalities).toEqual([
      "text",
      "image",
    ]);
  });

  it("matches claude-fable and muse-spark as multimodal", () => {
    const fable = resolveModelMeta("claude-fable-5");
    expect(fable.id).toBe("claude-fable");
    expect(fable.vendor).toBe("anthropic");
    expect(fable.input.modalities).toEqual(["text", "image"]);

    const muse = resolveModelMeta("muse-spark-1.3");
    expect(muse.id).toBe("muse-spark");
    expect(muse.input.modalities).toEqual(["text", "image"]);

    const qwen = resolveModelMeta("qwen3-vl-plus");
    expect(qwen.id).toBe("qwen3");
    expect(qwen.input.modalities).toEqual(["text", "image"]);
    expect(resolveModelMeta("Qwen3-235B-A22B").id).toBe("qwen3");
  });

  it("matches glm-5v-turbo as vision multimodal", () => {
    const meta = resolveModelMeta("glm-5v-turbo");
    expect(meta.id).toBe("glm-vision");
    expect(meta.input.modalities).toEqual(["text", "image"]);
  });

  it("matches LongCat-2.0 as multimodal", () => {
    const meta = resolveModelMeta("LongCat-2.0");
    expect(meta.id).toBe("longcat");
    expect(meta.input.modalities).toEqual(["text", "image"]);
  });

  it("matches mimo-v2.5 image and mimo-v2.5-pro text-only", () => {
    expect(resolveModelMeta("mimo-v2.5").id).toBe("mimo-v2.5");
    expect(resolveModelMeta("mimo-v2.5").input.modalities).toEqual(["text", "image"]);
    expect(resolveModelMeta("mimo-v2.5-pro").id).toBe("mimo-v2.5-pro");
    expect(resolveModelMeta("mimo-v2.5-pro").input.modalities).toEqual(["text"]);
  });

  it("matches gemini 3.x series as multimodal", () => {
    for (const id of [
      "gemini-2.5-flash",
      "gemini-3.1-flash",
      "gemini-3.1-pro",
      "gemini-3.5-flash",
      "gemini-3.6-flash",
    ]) {
      expect(resolveModelMeta(id, { vendor: "gemini" }).input.modalities).toEqual([
        "text",
        "image",
      ]);
    }
  });

  it("matches grok-4.x as multimodal", () => {
    for (const id of ["grok-4.1", "grok-4.20", "grok-4.3", "grok-4.5"]) {
      const meta = resolveModelMeta(id);
      expect(meta.id).toBe("grok");
      expect(meta.input.modalities).toEqual(["text", "image"]);
    }
  });

  it("uses conservative unknown fallback for unrecognized ids", () => {
    const meta = resolveModelMeta("totally-unknown-model-xyz");
    expect(meta.id).toBe(GLOBAL_UNKNOWN_MODEL_META.id);
    expect(meta.reasoning.supportsEffort).toBe(false);
    expect(meta.reasoning.supportsThinking).toBe(false);
    expect(meta.input.modalities).toEqual(["text"]);
    expect(meta.vision.enabled).toBe(false);
  });

  it("matches kimi k2.6 and kimi-k3 as multimodal", () => {
    for (const id of ["kimi-k2.6", "kimi-k3", "kimi-k3-preview"]) {
      const meta = resolveModelMeta(id);
      expect(meta.id).toBe("kimi");
      expect(meta.input.modalities).toEqual(["text", "image"]);
      expect(meta.vision.enabled).toBe(true);
    }
  });

  it("keeps gpt-3.5 text-only while other gpt-* are multimodal", () => {
    expect(resolveModelMeta("gpt-3.5-turbo").input.modalities).toEqual(["text"]);
    expect(resolveModelMeta("gpt-4.1").input.modalities).toEqual(["text", "image"]);
  });

  it("uses vendor default when family missing but vendor hint provided", () => {
    const meta = resolveModelMeta("custom-deployment-name", { vendor: "anthropic" });
    expect(meta.vendor).toBe("anthropic");
    expect(meta.reasoning.supportsEffort).toBe(true);
    expect(meta.anthropic?.supportsSystemRoleInMessages).toBe(true);
    expect(meta.anthropic?.supportsContextManagement).toBe(false);
    expect(meta.anthropic?.supportsStructuredOutputs).toBe(false);
    expect(meta.anthropic?.supportsDeferLoading).toBe(false);
    expect(meta.anthropic?.supportsToolReferenceBlocks).toBe(false);
    expect(meta.input.modalities).toContain("image");
  });

  it("matches OpenRouter stealth models without deferred tools", () => {
    const meta = resolveModelMeta("stealth/ox-alpha");
    expect(meta.id).toBe("stealth");
    expect(meta.anthropic?.supportsDeferLoading).toBe(false);
    expect(meta.anthropic?.supportsToolReferenceBlocks).toBe(false);
    expect(meta.input.modalities).toEqual(["text", "image"]);
  });

  it("resolves a representative model for every registered family", () => {
    const representatives: Record<string, string> = {
      "claude-haiku": "claude-haiku-4-5",
      "claude-sonnet": "claude-sonnet-4-20250514",
      "claude-opus": "claude-opus-4-20250514",
      "claude-fable": "claude-fable-1",
      stealth: "stealth/ox-alpha",
      qwen3: "qwen3-32b",
      "gpt-6": "gpt-6",
      "gpt-5.6": "gpt-5.6-terra",
      "gpt-5": "gpt-5.2",
      "o-series": "o3-mini",
      "gpt-4o": "gpt-4o",
      "gpt-4": "gpt-4.1",
      "gpt-3.5": "gpt-3.5-turbo",
      "gpt-generic": "gpt-oss-20b",
      "minimax-adaptive": "MiniMax-M4",
      "mimo-v2.6": "mimo-v2.6-pro",
      "mimo-v2.5-pro": "mimo-v2.5-pro",
      "mimo-v2.5": "mimo-v2.5",
      "muse-spark": "muse-spark-1",
      longcat: "longcat-2.0",
      kimi: "kimi-k2",
      grok: "grok-4",
      "glm-vision": "glm-4.5v",
      "glm-flash": "glm-5.3-flash",
      glm: "glm-5",
      "gemini-2.5-flash": "gemini-2.5-flash",
      "gemini-2.5-pro": "gemini-2.5-pro",
      "gemini-3-plus": "gemini-3.1-pro",
      gemini: "gemini-2.0-flash",
      "deepseek-flash": "deepseek-flash",
      "deepseek-v4-pro": "deepseek-v4-pro",
      "deepseek-reasoner": "deepseek-reasoner",
      "deepseek-chat": "deepseek-chat",
    };

    const families = listModelFamilies();
    const ids = families.map(family => family.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const family of families) {
      const sample = representatives[family.id];
      expect(sample, `missing representative for family ${family.id}`).toBeDefined();
      expect(resolveModelMeta(sample, { vendor: family.vendor }).id, sample).toBe(family.id);
    }
  });
});
