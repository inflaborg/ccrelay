import { describe, expect, it } from "vitest";
import { recommendPlatformRule } from "@/server/ruleTest/recommend";
import type { RuleScore } from "@/server/ruleTest/types";

function score(
  rule: RuleScore["rule"],
  cases: RuleScore["cases"],
  extra: Partial<RuleScore> = {}
): RuleScore {
  return {
    rule,
    cases,
    hostnameMatch: false,
    familyMatch: false,
    ...extra,
  };
}

describe("recommendPlatformRule", () => {
  it("recommends the only rule that passed tools", () => {
    const result = recommendPlatformRule({
      scores: [
        score("xai", [
          { rule: "xai", case: "chat", status: "pass" },
          { rule: "xai", case: "tools", status: "fail", reason: "upstream_rejected" },
        ]),
        score("azure-openai", [
          { rule: "azure-openai", case: "chat", status: "pass" },
          { rule: "azure-openai", case: "tools", status: "pass" },
        ]),
        score("none", [
          { rule: "none", case: "chat", status: "pass" },
          { rule: "none", case: "tools", status: "fail", reason: "tools_dropped" },
        ]),
      ],
    });
    expect(result.outcome).toBe("recommended");
    expect(result.rule).toBe("azure-openai");
    expect(result.reasons).toContain("only_tools_passed");
  });

  it("does not treat a dropped-tool success as a pass", () => {
    const result = recommendPlatformRule({
      scores: [
        score("none", [
          { rule: "none", case: "chat", status: "pass" },
          { rule: "none", case: "tools", status: "fail", reason: "tools_dropped" },
        ]),
      ],
    });
    expect(result.outcome).toBe("no_match");
  });

  it("returns equivalent when several rules tie", () => {
    const result = recommendPlatformRule({
      scores: [
        score("glm", [
          { rule: "glm", case: "chat", status: "pass" },
          { rule: "glm", case: "tools", status: "pass" },
        ]),
        score("none", [
          { rule: "none", case: "chat", status: "pass" },
          { rule: "none", case: "tools", status: "pass" },
        ]),
      ],
      autoRule: "none",
    });
    expect(result.outcome).toBe("equivalent");
    expect(result.equivalentRules).toEqual(["glm", "none"]);
    expect(result.rule).toBe("auto");
  });

  it("prefers a fingerprint over a weaker family hint", () => {
    const result = recommendPlatformRule({
      scores: [
        score(
          "xai",
          [
            { rule: "xai", case: "chat", status: "pass" },
            { rule: "xai", case: "tools", status: "pass" },
          ],
          { familyMatch: true }
        ),
        score(
          "azure-openai",
          [
            { rule: "azure-openai", case: "chat", status: "pass" },
            { rule: "azure-openai", case: "tools", status: "pass" },
          ],
          { fingerprint: "azure-openai" }
        ),
      ],
    });
    expect(result.rule).toBe("azure-openai");
  });

  it("suggests keep auto when automatic matching already selects the winner", () => {
    const result = recommendPlatformRule({
      scores: [
        score("glm", [
          { rule: "glm", case: "chat", status: "pass" },
          { rule: "glm", case: "tools", status: "pass" },
        ]),
        score("none", [
          { rule: "none", case: "chat", status: "degraded", reason: "think_tag_leak" },
          { rule: "none", case: "tools", status: "pass" },
        ]),
      ],
      autoRule: "glm",
    });
    expect(result.outcome).toBe("recommended");
    expect(result.rule).toBe("auto");
    expect(result.reasons).toContain("keep_auto");
  });

  it("excludes inconclusive candidates from a clear recommendation", () => {
    const result = recommendPlatformRule({
      scores: [
        score("minimax", [
          { rule: "minimax", case: "chat", status: "inconclusive", reason: "rate_limited" },
          { rule: "minimax", case: "tools", status: "pass" },
        ]),
        score("none", [
          { rule: "none", case: "chat", status: "pass" },
          { rule: "none", case: "tools", status: "pass" },
        ]),
      ],
    });
    expect(result.rule).toBe("none");
  });
});
