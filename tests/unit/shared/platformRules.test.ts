import { describe, expect, it } from "vitest";
import {
  PLATFORM_RULE_CATALOG,
  detectPlatformRuleId,
  platformRulesForProviderType,
  resolveAutomaticPlatformRule,
} from "@ccrelay/shared/platformRules";

describe("platform rule catalog", () => {
  it("keeps Xiaomi API ahead of the token-plan parent domain", () => {
    const ids = PLATFORM_RULE_CATALOG.map(entry => entry.id);
    expect(ids.indexOf("xiaomimimo")).toBeLessThan(ids.indexOf("xiaomimimo-token-plan"));
    expect(detectPlatformRuleId("https://api.xiaomimimo.com/v1")).toBe("xiaomimimo");
    expect(detectPlatformRuleId("https://token-plan-sgp.xiaomimimo.com/v1")).toBe(
      "xiaomimimo-token-plan"
    );
  });

  it("lets a matched hostname win over Azure compat", () => {
    expect(resolveAutomaticPlatformRule("https://api.z.ai/v1", "azure_openai")).toBe("glm");
    expect(resolveAutomaticPlatformRule("https://ai.corp.example/v1", "azure_openai")).toBe(
      "azure-openai"
    );
    expect(resolveAutomaticPlatformRule("https://ai.corp.example/v1")).toBeUndefined();
  });

  it("lists only GLM and LongCat for Anthropic providers", () => {
    expect(platformRulesForProviderType("anthropic").map(entry => entry.id)).toEqual([
      "glm",
      "longcat",
    ]);
    expect(platformRulesForProviderType("openai_chat")).toHaveLength(9);
    expect(platformRulesForProviderType("openai_responses").map(entry => entry.id)).toEqual([
      "azure-openai",
      "xai",
    ]);
  });
});
