/** Suggested ANTHROPIC_DEFAULT_*_MODEL values for Claude Code → CCRelay (user can change). */

export interface ClaudeCodeDefaultModels {
  fable: string;
  opus: string;
  sonnet: string;
  haiku: string;
}

/** Oldest Claude Code version whose built-in defaults CCRelay tracks. */
export const CLAUDE_CODE_DEFAULT_MODELS_MIN_VERSION = "2.1.226";

/**
 * Built-in alias defaults by the Claude Code version that introduced them.
 * Keep this list sorted by minVersion ascending. Unknown or older CLIs use the first row.
 */
export const CLAUDE_CODE_DEFAULT_MODEL_VERSIONS: ReadonlyArray<{
  minVersion: string;
  models: ClaudeCodeDefaultModels;
}> = [
  {
    minVersion: "2.1.226",
    models: {
      fable: "claude-fable-5",
      opus: "claude-opus-5",
      sonnet: "claude-sonnet-5",
      haiku: "claude-haiku-4-5",
    },
  },
  {
    minVersion: "2.1.257",
    models: {
      fable: "claude-fable-5-1",
      opus: "claude-opus-5",
      sonnet: "claude-sonnet-5",
      haiku: "claude-haiku-4-5",
    },
  },
  {
    minVersion: "2.1.280",
    models: {
      fable: "claude-fable-5-1",
      opus: "claude-opus-5-5",
      sonnet: "claude-sonnet-5",
      haiku: "claude-haiku-4-5",
    },
  },
  {
    minVersion: "2.1.284",
    models: {
      fable: "claude-fable-5-1",
      opus: "claude-opus-5-5",
      sonnet: "claude-sonnet-5-5",
      haiku: "claude-haiku-4-5",
    },
  },
  {
    minVersion: "2.1.293",
    models: {
      fable: "claude-fable-5-1",
      opus: "claude-opus-5-5",
      sonnet: "claude-sonnet-5-5",
      haiku: "claude-haiku-5-5",
    },
  },
  {
    minVersion: "2.1.321",
    models: {
      fable: "claude-fable-5-2",
      opus: "claude-opus-5-5",
      sonnet: "claude-sonnet-5-5",
      haiku: "claude-haiku-5-5",
    },
  },
  {
    minVersion: "2.1.354",
    models: {
      fable: "claude-fable-5-2",
      opus: "claude-opus-5-6",
      sonnet: "claude-sonnet-5-6",
      haiku: "claude-haiku-5-5",
    },
  },
];

/** Fallback defaults for Claude Code 2.1.226, also used when the CLI version is unknown. */
export const CLAUDE_CODE_DEFAULT_MODELS = CLAUDE_CODE_DEFAULT_MODEL_VERSIONS[0].models;

export function parseClaudeCodeVersion(
  version: string | undefined
): [number, number, number] | undefined {
  if (!version) {
    return undefined;
  }
  const match = version.trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return undefined;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareClaudeCodeVersions(
  left: [number, number, number],
  right: [number, number, number]
): number {
  for (let i = 0; i < 3; i++) {
    if (left[i] !== right[i]) {
      return left[i] - right[i];
    }
  }
  return 0;
}

/** Resolve suggested model IDs for a detected Claude Code version string. */
export function claudeCodeDefaultModelsForVersion(
  version: string | undefined
): ClaudeCodeDefaultModels {
  const parsed = parseClaudeCodeVersion(version);
  if (!parsed) {
    return CLAUDE_CODE_DEFAULT_MODELS;
  }

  let selected = CLAUDE_CODE_DEFAULT_MODELS;
  for (const entry of CLAUDE_CODE_DEFAULT_MODEL_VERSIONS) {
    const minVersion = parseClaudeCodeVersion(entry.minVersion);
    if (!minVersion || compareClaudeCodeVersions(parsed, minVersion) < 0) {
      break;
    }
    selected = entry.models;
  }
  return selected;
}

export const CLAUDE_CODE_MODEL_CAPABILITIES = [
  "effort",
  "xhigh_effort",
  "max_effort",
  "thinking",
  "adaptive_thinking",
  "interleaved_thinking",
] as const;

export type ClaudeCodeModelCapability = (typeof CLAUDE_CODE_MODEL_CAPABILITIES)[number];

/** Default model name for Codex config.toml when user leaves the field empty. */
export const CODEX_DEFAULT_MODEL = "gpt-5.4-mini";
