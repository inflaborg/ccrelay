import { describe, expect, it } from "vitest";
import {
  displayedPlatformRule,
  persistPlatformRule,
  platformRuleOptions,
  ruleAppliesToProtocol,
} from "../../../web/src/features/providers/platformRuleUi";

describe("platformRuleUi", () => {
  it("maps a legacy Azure checkbox to azure-openai on a custom domain", () => {
    expect(
      displayedPlatformRule({
        openaiCompat: "azure_openai",
        baseUrl: "https://ai.corp.example/v1",
      })
    ).toBe("azure-openai");
  });

  it("keeps automatic matching when the official Azure host already matches", () => {
    expect(
      displayedPlatformRule({
        openaiCompat: "azure_openai",
        baseUrl: "https://example.cognitiveservices.azure.com/openai/v1",
      })
    ).toBe("auto");
  });

  it("filters anthropic options to glm, longcat, auto, and none", () => {
    expect(platformRuleOptions("anthropic")).toEqual(["auto", "glm", "longcat", "none"]);
    expect(ruleAppliesToProtocol("xai", "anthropic")).toBe(false);
    expect(ruleAppliesToProtocol("glm", "anthropic")).toBe(true);
  });

  it("does not persist auto", () => {
    expect(persistPlatformRule("auto")).toBeUndefined();
    expect(persistPlatformRule("glm")).toBe("glm");
  });
});
