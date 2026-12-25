import { describe, it, expect } from "vitest";
import {
  isLocalProxyAnthropicBase,
  isLocalProxyCodexBase,
  parseTomlLite,
  expectedClaudeDesktopCustomHeaders,
  hasExpectedClaudeDesktopCustomHeaders,
  isCoworkEgressAllowed,
  getClaudeCodeEnvGaps,
  getClaudeDesktopConfigGaps,
  buildClaudeCodeFields,
  buildClaudeDesktopFields,
  buildCodexFields,
  patchCodexConfigContent,
  patchCodexBearerTokenOnly,
  patchClaudeCodeAuthTokenOnly,
  patchClaudeDesktopApiKeyOnly,
  claudeCodeReadyForApiKeyWrite,
  codexReadyForApiKeyWrite,
  claudeDesktopReadyForApiKeyWrite,
  classifyClientApiKeySetup,
  CCRELAY_CLIENT_KEY_PLACEHOLDER,
  CLAUDE_DESKTOP_SEALED_DISPLAY,
  applyClaudeDefaultModelsToEnv,
  readClaudeDefaultModelsFromEnv,
  removeClaudeCodeModelEnvKeys,
  normalizeClaudeModelCapabilities,
} from "@/api/clientConfig";
import { CCRELAY_MODEL_ALIAS_HEADER } from "@/converter/models-fallback";

describe("clientConfig URL helpers", () => {
  it("isLocalProxyAnthropicBase requires localhost/127.0.0.1, port, and /anthropic path", () => {
    expect(isLocalProxyAnthropicBase("http://127.0.0.1:7575/anthropic", 7575)).toBe(true);
    expect(isLocalProxyAnthropicBase("http://localhost:7575/anthropic/", 7575)).toBe(true);
    expect(isLocalProxyAnthropicBase("http://127.0.0.1:7575", 7575)).toBe(false);
    expect(isLocalProxyAnthropicBase("http://127.0.0.1:9999", 7575)).toBe(false);
  });

  it("isLocalProxyCodexBase requires /openai path", () => {
    expect(isLocalProxyCodexBase("http://127.0.0.1:7575/openai", 7575)).toBe(true);
    expect(isLocalProxyCodexBase("http://localhost:7575/openai/", 7575)).toBe(true);
    expect(isLocalProxyCodexBase("http://127.0.0.1:7575/v1", 7575)).toBe(false);
    expect(isLocalProxyCodexBase("http://127.0.0.1:7575", 7575)).toBe(false);
  });
});

describe("parseTomlLite", () => {
  it("reads model_provider and [model_providers.ccrelay]", () => {
    const raw = `model = "m"
model_provider = "ccrelay"
[model_providers.ccrelay]
base_url = "http://127.0.0.1:7575/openai"
`;
    const t = parseTomlLite(raw);
    expect(t.top.model_provider).toBe("ccrelay");
    expect(t.sections["model_providers.ccrelay"]?.base_url).toBe("http://127.0.0.1:7575/openai");
  });
});

describe("Claude Desktop custom headers", () => {
  it("expectedClaudeDesktopCustomHeaders includes x-ccrelay-model-alias", () => {
    expect(expectedClaudeDesktopCustomHeaders()).toEqual({
      [CCRELAY_MODEL_ALIAS_HEADER]: "1",
    });
  });

  it("hasExpectedClaudeDesktopCustomHeaders requires non-empty alias header", () => {
    expect(hasExpectedClaudeDesktopCustomHeaders(undefined)).toBe(false);
    expect(hasExpectedClaudeDesktopCustomHeaders({})).toBe(false);
    expect(hasExpectedClaudeDesktopCustomHeaders({ [CCRELAY_MODEL_ALIAS_HEADER]: "" })).toBe(false);
    expect(hasExpectedClaudeDesktopCustomHeaders({ [CCRELAY_MODEL_ALIAS_HEADER]: "1" })).toBe(true);
  });

  it("hasExpectedClaudeDesktopCustomHeaders is case-insensitive on header key", () => {
    expect(hasExpectedClaudeDesktopCustomHeaders({ "X-CCRelay-Model-Alias": "1" })).toBe(true); // eslint-disable-line @typescript-eslint/naming-convention -- HTTP header wire name
    expect(hasExpectedClaudeDesktopCustomHeaders({ "X-CCRELAY-MODEL-ALIAS": "yes" })).toBe(true); // eslint-disable-line @typescript-eslint/naming-convention -- HTTP header wire name
  });

  it("getClaudeDesktopConfigGaps reports missing inferenceCustomHeaders", () => {
    const gaps = getClaudeDesktopConfigGaps(
      {
        inferenceGatewayBaseUrl: "http://127.0.0.1:7575/anthropic",
        inferenceProvider: "gateway",
        inferenceGatewayApiKey: "1",
        coworkEgressAllowedHosts: ["*"],
        disableEssentialTelemetry: true,
        disableNonessentialTelemetry: true,
      },
      7575,
      "3p"
    );
    expect(gaps.gaps).toContain("inferenceCustomHeaders");
    expect(gaps.baseOk).toBe(true);
  });

  it("getClaudeDesktopConfigGaps passes when template fields are complete", () => {
    const gaps = getClaudeDesktopConfigGaps(
      {
        inferenceGatewayBaseUrl: "http://127.0.0.1:7575/anthropic",
        inferenceProvider: "gateway",
        inferenceGatewayApiKey: "1",
        coworkEgressAllowedHosts: ["*"],
        inferenceCustomHeaders: { [CCRELAY_MODEL_ALIAS_HEADER]: "1" },
        disableEssentialTelemetry: true,
        disableNonessentialTelemetry: true,
      },
      7575,
      "3p"
    );
    expect(gaps.gaps).toEqual([]);
  });
});

describe("coworkEgressAllowedHosts", () => {
  it("isCoworkEgressAllowed requires non-empty array including *", () => {
    expect(isCoworkEgressAllowed(["*"])).toBe(true);
    expect(isCoworkEgressAllowed(["example.com", "*"])).toBe(true);
    expect(isCoworkEgressAllowed([])).toBe(false);
    expect(isCoworkEgressAllowed(["example.com"])).toBe(false);
    expect(isCoworkEgressAllowed(undefined)).toBe(false);
  });
});

describe("Claude Code env gaps", () => {
  const port = 7575;

  /* eslint-disable @typescript-eslint/naming-convention -- Claude Code settings.json env keys */
  it("getClaudeCodeEnvGaps requires semantic env rules when only base URL is set", () => {
    expect(
      getClaudeCodeEnvGaps(
        {
          ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
        },
        port
      )
    ).toEqual([
      "ANTHROPIC_AUTH_TOKEN",
      "API_TIMEOUT_MS",
      "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
    ]);
  });

  it("buildClaudeCodeFields accepts localhost base URL", () => {
    const fields = buildClaudeCodeFields(
      {
        ANTHROPIC_BASE_URL: "http://localhost:7575/anthropic",
      },
      port
    );
    const base = fields.find(f => f.key === "ANTHROPIC_BASE_URL");
    expect(base?.ok).toBe(true);
  });

  it("buildClaudeCodeFields accepts any non-empty auth token", () => {
    const fields = buildClaudeCodeFields(
      {
        ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
        ANTHROPIC_AUTH_TOKEN: "my-token",
        API_TIMEOUT_MS: "600000",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: true,
      },
      port
    );
    expect(fields.every(f => f.ok)).toBe(true);
    expect(fields.find(f => f.key === "ANTHROPIC_AUTH_TOKEN")?.expected).toBe("(non-empty)");
  });

  it("buildClaudeCodeFields rejects invalid API_TIMEOUT_MS", () => {
    const fields = buildClaudeCodeFields(
      {
        ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
        ANTHROPIC_AUTH_TOKEN: "t",
        API_TIMEOUT_MS: "0",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: 1,
      },
      port
    );
    expect(fields.find(f => f.key === "API_TIMEOUT_MS")?.ok).toBe(false);
  });

  it("buildClaudeCodeFields gaps align with fields filter", () => {
    const env = {
      ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
      ANTHROPIC_AUTH_TOKEN: "t",
    };
    const fields = buildClaudeCodeFields(env, port);
    const gapKeys = fields.filter(f => !f.ok).map(f => f.key);
    expect(getClaudeCodeEnvGaps(env, port)).toEqual(gapKeys);
  });
  /* eslint-enable @typescript-eslint/naming-convention */
});

describe("Claude Desktop fields", () => {
  const fullTemplate = {
    inferenceGatewayBaseUrl: "http://127.0.0.1:7575/anthropic",
    inferenceProvider: "gateway",
    inferenceGatewayApiKey: "1",
    coworkEgressAllowedHosts: ["*"],
    inferenceCustomHeaders: { [CCRELAY_MODEL_ALIAS_HEADER]: "1" },
    disableEssentialTelemetry: true,
    disableNonessentialTelemetry: true,
  };

  it("buildClaudeDesktopFields marks all fields ok for full template with deploymentMode 3p", () => {
    const fields = buildClaudeDesktopFields(fullTemplate, 7575, "3p");
    expect(fields.every(f => f.ok)).toBe(true);
    expect(fields.map(f => f.key)).toContain("deploymentMode");
  });

  it("buildClaudeDesktopFields uses rule hints for custom headers and egress", () => {
    const fields = buildClaudeDesktopFields(fullTemplate, 7575, "3p");
    expect(fields.find(f => f.key === "inferenceCustomHeaders")?.expected).toBe(
      "x-ccrelay-model-alias: (non-empty, key case-insensitive)"
    );
    expect(fields.find(f => f.key === "coworkEgressAllowedHosts")?.expected).toBe(
      '(non-empty array including "*")'
    );
  });

  it("buildClaudeDesktopFields reports inferenceCustomHeaders gap when empty", () => {
    const fields = buildClaudeDesktopFields(
      { ...fullTemplate, inferenceCustomHeaders: {} },
      7575,
      "3p"
    );
    const gapKeys = fields.filter(f => !f.ok).map(f => f.key);
    expect(gapKeys).toEqual(["inferenceCustomHeaders"]);
    expect(
      getClaudeDesktopConfigGaps({ ...fullTemplate, inferenceCustomHeaders: {} }, 7575, "3p").gaps
    ).toEqual(gapKeys);
  });

  it("buildClaudeDesktopFields accepts egress array with * among other hosts", () => {
    const fields = buildClaudeDesktopFields(
      { ...fullTemplate, coworkEgressAllowedHosts: ["example.com", "*"] },
      7575,
      "3p"
    );
    expect(fields.find(f => f.key === "coworkEgressAllowedHosts")?.ok).toBe(true);
  });
});

describe("Codex fields", () => {
  it("buildCodexFields reports model gap when provider is set but model is empty", () => {
    const toml = parseTomlLite(`model_provider = "ccrelay"
[model_providers.ccrelay]
base_url = "http://127.0.0.1:7575/openai"
`);
    const fields = buildCodexFields(toml, 7575);
    expect(fields.map(f => f.key)).toEqual([
      "model_provider",
      "model_providers.ccrelay.base_url",
      "model",
      "model_catalog_json",
    ]);
    const gapKeys = fields.filter(f => !f.ok).map(f => f.key);
    expect(gapKeys).toContain("model");
    expect(gapKeys).toContain("model_catalog_json");
  });

  it("marks model stale when it is not in the current provider list", () => {
    const toml = parseTomlLite(`model = "old-provider-model"
model_provider = "ccrelay"
model_catalog_json = "ccrelay-model-catalog.json"
[model_providers.ccrelay]
base_url = "http://127.0.0.1:7575/openai"
`);
    const fields = buildCodexFields(toml, 7575, ["deepseek-v4-flash", "deepseek-v4-pro"]);
    const modelField = fields.find(f => f.key === "model");
    expect(modelField?.ok).toBe(false);
    expect(modelField?.expected).toBe("(current provider models)");
    expect(modelField?.current).toBe("old-provider-model");
  });

  it("accepts model when it belongs to the current provider list", () => {
    const toml = parseTomlLite(`model = "deepseek-v4-flash"
model_provider = "ccrelay"
[model_providers.ccrelay]
base_url = "http://127.0.0.1:7575/openai"
`);
    const fields = buildCodexFields(toml, 7575, ["deepseek-v4-flash", "deepseek-v4-pro"]);
    expect(fields.find(f => f.key === "model")?.ok).toBe(true);
  });

  it("patchCodexConfigContent keeps unrelated settings", () => {
    const existing = `model = "old"
model_provider = "openai"
notify = ["turn-ended"]

[desktop]
localeOverride = "zh-CN"

[model_providers.ccrelay]
name = "Other"
base_url = "http://127.0.0.1:1/openai"
`;
    const patched = patchCodexConfigContent(existing, 7575, "gpt-6-sol");
    expect(patched).toContain('model = "gpt-6-sol"');
    expect(patched).toContain('model_provider = "ccrelay"');
    expect(patched).toContain('model_catalog_json = "ccrelay-model-catalog.json"');
    expect(patched).toContain('base_url = "http://127.0.0.1:7575/openai"');
    expect(patched).toContain('name = "CCRelay"');
    expect(patched).toContain('localeOverride = "zh-CN"');
    expect(patched).toContain('notify = ["turn-ended"]');
    expect(patched).not.toContain('model = "old"');
  });

  it("patchCodexConfigContent writes experimental_bearer_token when a key is provided", () => {
    const patched = patchCodexConfigContent("", 7575, "gpt-6-sol", "sk-ccrelay-live-key");
    expect(patched).toContain('experimental_bearer_token = "sk-ccrelay-live-key"');
  });
});

describe("Client Config API key checks", () => {
  const port = 7575;
  const liveKey = "sk-ccrelay-live-key-value";
  const ctx = { enabled: true, keys: [{ key: liveKey, enabled: true }] };

  /* eslint-disable @typescript-eslint/naming-convention -- Claude Code settings.json env keys */
  it("rejects a placeholder or unknown Claude Code token when keys are enabled", () => {
    const placeholder = buildClaudeCodeFields(
      {
        ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
        ANTHROPIC_AUTH_TOKEN: CCRELAY_CLIENT_KEY_PLACEHOLDER,
        API_TIMEOUT_MS: "600000",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: true,
      },
      port,
      ctx
    );
    expect(placeholder.find(f => f.key === "ANTHROPIC_AUTH_TOKEN")?.ok).toBe(false);

    const live = buildClaudeCodeFields(
      {
        ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
        ANTHROPIC_AUTH_TOKEN: liveKey,
        API_TIMEOUT_MS: "600000",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: true,
      },
      port,
      ctx
    );
    const tokenField = live.find(f => f.key === "ANTHROPIC_AUTH_TOKEN");
    expect(tokenField?.ok).toBe(true);
    expect(tokenField?.current).not.toBe(liveKey);
  });
  /* eslint-enable @typescript-eslint/naming-convention */

  it("rejects Claude Desktop placeholder 1 and accepts a live key", () => {
    const base = {
      inferenceGatewayBaseUrl: "http://127.0.0.1:7575/anthropic",
      inferenceProvider: "gateway",
      coworkEgressAllowedHosts: ["*"],
      inferenceCustomHeaders: { [CCRELAY_MODEL_ALIAS_HEADER]: "1" },
    };
    expect(
      buildClaudeDesktopFields({ ...base, inferenceGatewayApiKey: "1" }, port, "3p", ctx).find(
        f => f.key === "inferenceGatewayApiKey"
      )?.ok
    ).toBe(false);
    expect(
      buildClaudeDesktopFields({ ...base, inferenceGatewayApiKey: liveKey }, port, "3p", ctx).find(
        f => f.key === "inferenceGatewayApiKey"
      )?.ok
    ).toBe(true);
  });

  it("requires a matching Codex bearer token when keys are enabled", () => {
    const toml = parseTomlLite(`model = "gpt-6-sol"
model_provider = "ccrelay"
model_catalog_json = "ccrelay-model-catalog.json"
[model_providers.ccrelay]
base_url = "http://127.0.0.1:7575/openai"
experimental_bearer_token = "${liveKey}"
`);
    const fields = buildCodexFields(toml, port, undefined, ctx);
    expect(
      fields.find(f => f.key === "model_providers.ccrelay.experimental_bearer_token")?.ok
    ).toBe(true);
  });

  it("accepts a Claude Desktop sealed key when the recorded key is still enabled", () => {
    const sealed = "__sealed__:v1:desktop-ciphertext";
    const recorded = {
      enabled: true,
      keys: [{ id: "key-1", name: "Laptop", key: liveKey, enabled: true }],
      claudeDesktopApiKeyId: "key-1",
    };
    const fields = buildClaudeDesktopFields(
      {
        inferenceGatewayBaseUrl: "http://127.0.0.1:7575/anthropic",
        inferenceProvider: "gateway",
        inferenceGatewayApiKey: sealed,
        coworkEgressAllowedHosts: ["*"],
        inferenceCustomHeaders: { [CCRELAY_MODEL_ALIAS_HEADER]: "1" },
      },
      port,
      "3p",
      recorded
    );
    const keyField = fields.find(f => f.key === "inferenceGatewayApiKey");
    expect(keyField?.ok).toBe(true);
    expect(keyField?.current).toBe(CLAUDE_DESKTOP_SEALED_DISPLAY);
    expect(keyField?.current).not.toContain("__sealed__");
  });

  it("rejects a Claude Desktop sealed key after the recorded key is changed or disabled", () => {
    const sealed = "__sealed__:v1:desktop-ciphertext";
    const base = {
      inferenceGatewayBaseUrl: "http://127.0.0.1:7575/anthropic",
      inferenceProvider: "gateway",
      inferenceGatewayApiKey: sealed,
      coworkEgressAllowedHosts: ["*"],
      inferenceCustomHeaders: { [CCRELAY_MODEL_ALIAS_HEADER]: "1" },
    };
    expect(
      buildClaudeDesktopFields(base, port, "3p", {
        enabled: true,
        keys: [
          { id: "key-1", name: "Laptop", key: liveKey, enabled: false },
          { id: "key-2", name: "Phone", key: "sk-ccrelay-other", enabled: true },
        ],
        claudeDesktopApiKeyId: "key-1",
      }).find(f => f.key === "inferenceGatewayApiKey")?.ok
    ).toBe(false);
    expect(
      buildClaudeDesktopFields(base, port, "3p", {
        enabled: true,
        keys: [{ id: "key-2", name: "Phone", key: "sk-ccrelay-other", enabled: true }],
        claudeDesktopApiKeyId: "key-1",
      }).find(f => f.key === "inferenceGatewayApiKey")?.ok
    ).toBe(false);
  });
});

describe("Client Config API key-only writes", () => {
  const port = 7575;
  const liveKey = "sk-ccrelay-live-key-value";

  /* eslint-disable @typescript-eslint/naming-convention -- Claude Code settings.json env keys */
  it("writes only the Claude Code auth token and rejects a client that is not pointed at CCRelay", () => {
    const root = {
      env: {
        ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
        ANTHROPIC_AUTH_TOKEN: CCRELAY_CLIENT_KEY_PLACEHOLDER,
        API_TIMEOUT_MS: "600000",
      },
      theme: "dark",
    };
    expect(claudeCodeReadyForApiKeyWrite(root, port)).toBe(true);
    const next = patchClaudeCodeAuthTokenOnly(root, liveKey);
    expect(next.theme).toBe("dark");
    expect(next.env).toEqual({
      ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
      ANTHROPIC_AUTH_TOKEN: liveKey,
      API_TIMEOUT_MS: "600000",
    });
    expect(
      claudeCodeReadyForApiKeyWrite(
        { env: { ANTHROPIC_BASE_URL: "https://api.anthropic.com" } },
        port
      )
    ).toBe(false);
  });
  /* eslint-enable @typescript-eslint/naming-convention */

  it("writes only the Codex bearer token and rejects a client that is not pointed at CCRelay", () => {
    const existing = `model = "gpt-6-sol"
model_provider = "ccrelay"
localeOverride = "zh-CN"

[model_providers.ccrelay]
name = "CCRelay"
base_url = "http://127.0.0.1:7575/openai"
`;
    expect(codexReadyForApiKeyWrite(existing, port)).toBe(true);
    const patched = patchCodexBearerTokenOnly(existing, liveKey);
    expect(patched).toContain(`experimental_bearer_token = "${liveKey}"`);
    expect(patched).toContain('model = "gpt-6-sol"');
    expect(patched).toContain('localeOverride = "zh-CN"');
    expect(patched).toContain('base_url = "http://127.0.0.1:7575/openai"');
    expect(codexReadyForApiKeyWrite('model_provider = "openai"\n', port)).toBe(false);
    expect(patchCodexBearerTokenOnly('model_provider = "openai"\n', liveKey)).toBeUndefined();
  });

  it("writes only the Claude Desktop gateway key and rejects a client that is not pointed at CCRelay", () => {
    const config = {
      inferenceGatewayBaseUrl: "http://127.0.0.1:7575/anthropic",
      inferenceProvider: "gateway",
      inferenceGatewayApiKey: "1",
      disableEssentialTelemetry: true,
    };
    expect(claudeDesktopReadyForApiKeyWrite(config, port)).toBe(true);
    expect(patchClaudeDesktopApiKeyOnly(config, liveKey)).toEqual({
      ...config,
      inferenceGatewayApiKey: liveKey,
    });
    expect(
      claudeDesktopReadyForApiKeyWrite(
        { inferenceGatewayBaseUrl: "https://api.anthropic.com", inferenceGatewayApiKey: "1" },
        port
      )
    ).toBe(false);
  });
});

describe("Client API key setup classification", () => {
  const liveKey = "sk-ccrelay-live-key-value";
  const ctx = {
    enabled: true,
    keys: [{ id: "key-1", name: "Laptop", key: liveKey, enabled: true }],
  };

  it("separates unconfigured, missing, valid, invalid, and sealed keys", () => {
    expect(classifyClientApiKeySetup(false, liveKey, ctx)).toBe("not_configured");
    expect(classifyClientApiKeySetup(true, undefined, ctx)).toBe("missing_key");
    expect(classifyClientApiKeySetup(true, CCRELAY_CLIENT_KEY_PLACEHOLDER, ctx)).toBe(
      "missing_key"
    );
    expect(classifyClientApiKeySetup(true, "1", ctx)).toBe("missing_key");
    expect(classifyClientApiKeySetup(true, liveKey, ctx)).toBe("valid_key");
    expect(classifyClientApiKeySetup(true, "sk-ccrelay-disabled-or-unknown", ctx)).toBe(
      "invalid_key"
    );
    expect(classifyClientApiKeySetup(true, "__sealed__:v1:desktop-ciphertext", ctx)).toBe("sealed");
  });

  it("treats a disabled key as invalid when the stored value is still plaintext", () => {
    expect(
      classifyClientApiKeySetup(true, liveKey, {
        enabled: true,
        keys: [{ id: "key-1", name: "Laptop", key: liveKey, enabled: false }],
      })
    ).toBe("invalid_key");
  });
});

describe("Claude Code default model env", () => {
  /* eslint-disable @typescript-eslint/naming-convention -- Claude Code settings.json env keys */
  it("reads Fable, descriptions, and capabilities from settings env", () => {
    expect(
      readClaudeDefaultModelsFromEnv({
        ANTHROPIC_DEFAULT_FABLE_MODEL: "claude-fable-5-2",
        ANTHROPIC_DEFAULT_OPUS_MODEL: "claude-opus-4-7",
        ANTHROPIC_DEFAULT_FABLE_MODEL_DESCRIPTION: "Long-running tasks",
        ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES: "effort,thinking",
      })
    ).toEqual({
      fable: "claude-fable-5-2",
      opus: "claude-opus-4-7",
      fableDescription: "Long-running tasks",
      opusCapabilities: "effort,thinking",
    });
  });

  it("writes model ids, descriptions, and normalized capabilities", () => {
    expect(
      applyClaudeDefaultModelsToEnv(
        { ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic" },
        {
          fable: "claude-fable-5-2",
          fableDescription: "Long-running tasks",
          fableCapabilities: " thinking, effort, unknown, thinking ",
        }
      )
    ).toEqual({
      ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
      ANTHROPIC_DEFAULT_FABLE_MODEL: "claude-fable-5-2",
      ANTHROPIC_DEFAULT_FABLE_MODEL_DESCRIPTION: "Long-running tasks",
      ANTHROPIC_DEFAULT_FABLE_MODEL_SUPPORTED_CAPABILITIES: "effort,thinking",
    });
  });

  it("clears description and capability keys when the saved value is empty", () => {
    expect(
      applyClaudeDefaultModelsToEnv(
        {
          ANTHROPIC_DEFAULT_FABLE_MODEL: "claude-fable-5-2",
          ANTHROPIC_DEFAULT_FABLE_MODEL_DESCRIPTION: "Long-running tasks",
          ANTHROPIC_DEFAULT_FABLE_MODEL_SUPPORTED_CAPABILITIES: "effort,thinking",
        },
        {
          fableDescription: "",
          fableCapabilities: "  ",
        }
      )
    ).toEqual({
      ANTHROPIC_DEFAULT_FABLE_MODEL: "claude-fable-5-2",
    });
  });

  it("removes Fable, description, and capability keys on restore", () => {
    const env = {
      ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
      ANTHROPIC_DEFAULT_FABLE_MODEL: "claude-fable-5-2",
      ANTHROPIC_DEFAULT_OPUS_MODEL_DESCRIPTION: "Custom Opus",
      ANTHROPIC_DEFAULT_HAIKU_MODEL_SUPPORTED_CAPABILITIES: "thinking",
      KEEP_ME: "yes",
    };
    expect(removeClaudeCodeModelEnvKeys(env)).toBe(3);
    expect(env).toEqual({
      ANTHROPIC_BASE_URL: "http://127.0.0.1:7575/anthropic",
      KEEP_ME: "yes",
    });
  });

  it("keeps documented capability order and drops unknown values", () => {
    expect(normalizeClaudeModelCapabilities("interleaved_thinking, effort, nope")).toBe(
      "effort,interleaved_thinking"
    );
  });
  /* eslint-enable @typescript-eslint/naming-convention */
});
