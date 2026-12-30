/**
 * Platform-rule batch test types. Reason strings are stable codes; the UI translates them.
 */

import type { PlatformRuleSetting } from "../../shared/platformRules";
import type { WizardEndpointVariantInput } from "../../api/wizardUpstream";

export type RuleTestCaseId =
  | "chat"
  | "tools"
  | "web_search"
  | "chat_web_search"
  | "codex_tools"
  | "stream";

export type RuleTestStatus = "pass" | "degraded" | "fail" | "unsupported" | "inconclusive";

export type RuleTestOutcome = "recommended" | "equivalent" | "no_match" | "unreachable";

export interface RuleTestRequest {
  apiKey?: string;
  providerId?: string;
  modelId: string;
  variant: WizardEndpointVariantInput;
  includeWebSearch?: boolean;
}

export type RuleTestEvent =
  | { type: "start"; candidates: PlatformRuleSetting[]; requestCount: number }
  | {
      type: "case";
      rule: PlatformRuleSetting;
      case: RuleTestCaseId;
      status: RuleTestStatus;
      reason?: string;
      httpStatus?: number;
      upstreamError?: string;
    }
  | {
      type: "done";
      outcome: RuleTestOutcome;
      rule?: PlatformRuleSetting;
      equivalentRules?: PlatformRuleSetting[];
      reasons: string[];
    };

export interface RuleCaseResult {
  rule: PlatformRuleSetting;
  case: RuleTestCaseId;
  status: RuleTestStatus;
  reason?: string;
  httpStatus?: number;
  upstreamError?: string;
}

export interface RuleScore {
  rule: PlatformRuleSetting;
  cases: RuleCaseResult[];
  fingerprint?: string;
  hostnameMatch: boolean;
  familyMatch: boolean;
}

export interface RecommendInput {
  scores: RuleScore[];
  autoRule?: PlatformRuleSetting;
}

export interface RecommendResult {
  outcome: RuleTestOutcome;
  rule?: PlatformRuleSetting;
  equivalentRules?: PlatformRuleSetting[];
  reasons: string[];
}
