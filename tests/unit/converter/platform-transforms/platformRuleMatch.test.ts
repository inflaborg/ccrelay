/* eslint-disable @typescript-eslint/naming-convention -- YAML snake_case field */

import { describe, expect, it } from "vitest";
import { matchHostedToolRuleForBaseUrl } from "@/converter/platform-transforms";
import { parseProvider } from "@/config/provider-utils";
import { FileConfigSchema } from "@/types";

describe("platformRule matching", () => {
  it("forces a rule on a custom domain", () => {
    expect(
      matchHostedToolRuleForBaseUrl("https://ai.corp.example/v1", { platformRule: "glm" })?.provider
    ).toBe("glm");
  });

  it("lets a manual rule override the hostname", () => {
    expect(
      matchHostedToolRuleForBaseUrl("https://api.z.ai/v1", { platformRule: "deepseek" })?.provider
    ).toBe("deepseek");
  });

  it("applies no rule when platformRule is none, even on an official host", () => {
    expect(
      matchHostedToolRuleForBaseUrl("https://api.z.ai/v1", { platformRule: "none" })
    ).toBeUndefined();
  });

  it("keeps hostname matching ahead of openaiCompat when platformRule is omitted", () => {
    expect(
      matchHostedToolRuleForBaseUrl("https://api.z.ai/v1", { openaiCompat: "azure_openai" })
        ?.provider
    ).toBe("glm");
    expect(
      matchHostedToolRuleForBaseUrl("https://ai.corp.example/v1", { openaiCompat: "azure_openai" })
        ?.provider
    ).toBe("azure-openai");
  });

  it("treats an unknown rule id as automatic matching", () => {
    expect(
      matchHostedToolRuleForBaseUrl("https://api.z.ai/v1", { platformRule: "not-a-rule" })?.provider
    ).toBe("glm");
  });
});

describe("platformRule config", () => {
  it("accepts an unknown platformRule string so one bad value does not drop the file", () => {
    const result = FileConfigSchema.safeParse({
      providers: {
        a: { name: "a", baseUrl: "https://ai.corp.example", platformRule: "typo" },
        b: { name: "b", baseUrl: "https://api.z.ai" },
      },
    });
    expect(result.success).toBe(true);
  });

  it("loads a known rule and ignores an unknown one", () => {
    expect(
      parseProvider("corp", {
        name: "corp",
        baseUrl: "https://ai.corp.example",
        mode: "inject",
        platformRule: "glm",
      }).platformRule
    ).toBe("glm");
    expect(
      parseProvider("corp", {
        name: "corp",
        baseUrl: "https://ai.corp.example",
        mode: "inject",
        platform_rule: "not-a-rule",
      }).platformRule
    ).toBeUndefined();
    expect(
      parseProvider("corp", {
        name: "corp",
        baseUrl: "https://ai.corp.example",
        mode: "inject",
        platformRule: "auto",
      }).platformRule
    ).toBeUndefined();
  });
});
