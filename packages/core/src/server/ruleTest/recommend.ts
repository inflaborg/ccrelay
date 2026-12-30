/**
 * Fixed ranking for platform-rule batch tests. No model is used as a judge.
 */

import type { PlatformRuleSetting } from "../../shared/platformRules";
import type { RecommendInput, RecommendResult, RuleScore } from "./types";

function hasStatus(score: RuleScore, status: RuleScore["cases"][number]["status"]): boolean {
  return score.cases.some(item => item.status === status);
}

function countStatus(score: RuleScore, status: RuleScore["cases"][number]["status"]): number {
  return score.cases.filter(item => item.status === status).length;
}

function webSearchPassed(score: RuleScore): boolean {
  return score.cases.some(item => item.case === "web_search" && item.status === "pass");
}

function compareScores(a: RuleScore, b: RuleScore): number {
  const degraded = countStatus(a, "degraded") - countStatus(b, "degraded");
  if (degraded !== 0) {
    return degraded;
  }
  const search = Number(webSearchPassed(b)) - Number(webSearchPassed(a));
  if (search !== 0) {
    return search;
  }
  const fingerprint = Number(Boolean(b.fingerprint)) - Number(Boolean(a.fingerprint));
  if (fingerprint !== 0) {
    return fingerprint;
  }
  const host = Number(b.hostnameMatch) - Number(a.hostnameMatch);
  if (host !== 0) {
    return host;
  }
  const family = Number(b.familyMatch) - Number(a.familyMatch);
  if (family !== 0) {
    return family;
  }
  return 0;
}

function uniqueRules(scores: RuleScore[]): PlatformRuleSetting[] {
  return scores.map(score => score.rule);
}

export function recommendPlatformRule(input: RecommendInput): RecommendResult {
  const viable = input.scores.filter(score => !hasStatus(score, "fail"));
  if (viable.length === 0) {
    return { outcome: "no_match", reasons: ["all_failed"] };
  }

  const conclusive = viable.filter(score => !hasStatus(score, "inconclusive"));
  const pool = conclusive.length > 0 ? conclusive : [];
  if (pool.length === 0) {
    return { outcome: "no_match", reasons: ["all_inconclusive"] };
  }

  const ranked = [...pool].sort(compareScores);
  const best = ranked[0];
  const tied = ranked.filter(score => compareScores(score, best) === 0);

  if (tied.length > 1) {
    const rules = uniqueRules(tied);
    const preferAuto = rules.includes("none") || input.autoRule === "auto";
    const suggested =
      input.autoRule && rules.includes(input.autoRule)
        ? input.autoRule
        : preferAuto && rules.includes("none")
          ? "none"
          : best.rule;
    return {
      outcome: "equivalent",
      rule: suggested === "none" && input.autoRule ? "auto" : suggested,
      equivalentRules: rules,
      reasons: ["equivalent_rules"],
    };
  }

  if (input.autoRule && input.autoRule === best.rule) {
    return {
      outcome: "recommended",
      rule: "auto",
      reasons: ["keep_auto", "single_best"],
    };
  }

  const reasons = ["single_best"];
  if (best.cases.some(item => item.case === "tools" && item.status === "pass")) {
    const othersFailedTools = input.scores.some(
      score =>
        score.rule !== best.rule &&
        score.cases.some(item => item.case === "tools" && item.status === "fail")
    );
    if (othersFailedTools) {
      reasons.unshift("only_tools_passed");
    }
  }
  if (best.fingerprint) {
    reasons.push("fingerprint");
  }

  return {
    outcome: "recommended",
    rule: best.rule,
    reasons,
  };
}
