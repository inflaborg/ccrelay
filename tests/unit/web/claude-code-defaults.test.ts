import { describe, expect, it } from "vitest";
import {
  CLAUDE_CODE_DEFAULT_MODELS,
  claudeCodeDefaultModelsForVersion,
  parseClaudeCodeVersion,
} from "../../../web/src/constants/claudeCodeDefaults";

describe("parseClaudeCodeVersion", () => {
  it("reads the numeric version from Claude Code CLI output", () => {
    expect(parseClaudeCodeVersion("2.1.226 (Claude Code)")).toEqual([2, 1, 226]);
  });

  it("returns undefined for missing or invalid values", () => {
    expect(parseClaudeCodeVersion(undefined)).toBeUndefined();
    expect(parseClaudeCodeVersion("Claude Code")).toBeUndefined();
  });
});

describe("claudeCodeDefaultModelsForVersion", () => {
  it("falls back to 2.1.226 defaults when the version is missing or older", () => {
    expect(claudeCodeDefaultModelsForVersion(undefined)).toEqual(CLAUDE_CODE_DEFAULT_MODELS);
    expect(claudeCodeDefaultModelsForVersion("2.1.200")).toEqual(CLAUDE_CODE_DEFAULT_MODELS);
    expect(claudeCodeDefaultModelsForVersion("2.1.226 (Claude Code)")).toEqual({
      fable: "claude-fable-5",
      opus: "claude-opus-5",
      sonnet: "claude-sonnet-5",
      haiku: "claude-haiku-4-5",
    });
  });

  it("picks the newest defaults whose minimum version is satisfied", () => {
    expect(claudeCodeDefaultModelsForVersion("2.1.257")).toMatchObject({
      fable: "claude-fable-5-1",
      opus: "claude-opus-5",
    });
    expect(claudeCodeDefaultModelsForVersion("2.1.280")).toMatchObject({
      opus: "claude-opus-5-5",
      sonnet: "claude-sonnet-5",
    });
    expect(claudeCodeDefaultModelsForVersion("2.1.284")).toMatchObject({
      sonnet: "claude-sonnet-5-5",
    });
    expect(claudeCodeDefaultModelsForVersion("2.1.293")).toMatchObject({
      haiku: "claude-haiku-5-5",
    });
    expect(claudeCodeDefaultModelsForVersion("2.1.321")).toMatchObject({
      fable: "claude-fable-5-2",
    });
    expect(claudeCodeDefaultModelsForVersion("2.1.354 (Claude Code)")).toEqual({
      fable: "claude-fable-5-2",
      opus: "claude-opus-5-6",
      sonnet: "claude-sonnet-5-6",
      haiku: "claude-haiku-5-5",
    });
  });
});
