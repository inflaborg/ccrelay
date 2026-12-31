/**
 * Client tool configuration (Claude Code ~/.claude/settings.json, Codex ~/.codex/config.toml)
 * GET/POST /ccrelay/api/client-config
 */

import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { loadModelProfiles, profileUpdate } from "../config/modelProfiles";
import { modelConnection } from "../converter/model-meta/toolCapabilities";
import type { ModelProfilesResponse } from "../converter/model-meta/profiles";
import type { ProxyServer } from "../server/handler";
import { isProviderType, type ApiKeysConfig, type ProviderType } from "../types";
import { maskApiKeyValue } from "../config/builders/api-keys";
import { CCRELAY_MODEL_ALIAS_HEADER } from "../converter/models-fallback";
import { redactHomeInPath } from "../utils/path-display";
import {
  claudeDesktopDir,
  detectClaudeCliVersion,
  scanClaudeDesktopBundles,
  type ClaudeCliVersionInfo,
  type ClaudeDesktopBundleVersions,
} from "./clientVersion";
import {
  CCRELAY_CODEX_MODEL_CATALOG_FILENAME,
  catalogFileExists,
  codexModelCatalogPath,
  collectCodexModelsFromProvider,
  collectCodexModelsFromSmartRouting,
  ensureCodexModelCatalogJsonField,
  isCcrelayCatalogPointer,
  readCodexCatalogExclude,
  readCodexCatalogPrimaryModel,
  readCodexCatalogVision,
  removeCodexModelCatalog,
  removeOwnedCodexModelCatalogJsonField,
  writeCodexModelCatalog,
  type CodexCatalogExclude,
  type CodexCatalogModelRef,
  type CodexCatalogVision,
} from "./codexModelCatalog";

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  // eslint-disable-next-line @typescript-eslint/naming-convention -- HTTP response header
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

async function parseJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}") as T);
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    req.on("error", reject);
  });
}

let serverInstance: ProxyServer | null = null;

export function setServer(server: ProxyServer | null): void {
  serverInstance = server;
}

const CLAUDE_SETTINGS = () => path.join(os.homedir(), ".claude", "settings.json");
const CODEX_CONFIG = () => path.join(os.homedir(), ".codex", "config.toml");

// Re-export for tests and callers that imported from clientConfig historically.
export { claudeDesktopDir } from "./clientVersion";
export type { ClaudeCliVersionInfo, ClaudeDesktopBundleVersions } from "./clientVersion";

export type ClientConfigItemStatus = "ok" | "missing" | "wrong_target" | "invalid";

export interface ClientConfigField {
  key: string;
  expected: string;
  current?: string;
  ok: boolean;
}

export interface ClientConfigItem {
  status: ClientConfigItemStatus;
  filePath: string;
  fields: ClientConfigField[];
  /** e.g. ANTHROPIC_BASE_URL or Codex base_url */
  currentValue?: string;
  /** Claude Desktop inferenceCustomHeaders when readable */
  customHeaders?: Record<string, string>;
  /** Expected Claude Desktop inferenceCustomHeaders for Cowork alias mode */
  expectedCustomHeaders?: Record<string, string>;
  /** For Codex, which model_provider is selected */
  modelProvider?: string;
  /** For Codex, the current model value from config.toml */
  model?: string;
  message?: string;
  /** Name of the CCRelay API key currently written into this client. */
  apiKeyName?: string;
  /** Claude Desktop encrypted the stored key, so CCRelay cannot read it back. */
  apiKeySealed?: boolean;
  /**
   * How this client's API key stands when API keys are enabled.
   * `sealed` means Claude Desktop encrypted the value and CCRelay cannot read it back.
   */
  apiKeySetup?: ClientApiKeySetup;
}

export type ClientApiKeySetup =
  | "not_configured"
  | "missing_key"
  | "invalid_key"
  | "valid_key"
  | "sealed";

function formatScalarFieldValue(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return undefined;
}

function resolveStatusFromFields(
  fields: ClientConfigField[],
  options: { baseUrlKey?: string; hasInvalidBaseType?: boolean }
): ClientConfigItemStatus {
  if (options.hasInvalidBaseType) {
    return "wrong_target";
  }
  const baseKey = options.baseUrlKey;
  if (baseKey) {
    const baseField = fields.find(f => f.key === baseKey);
    if (baseField && !baseField.ok && baseField.current !== undefined && baseField.current !== "") {
      return "wrong_target";
    }
  }
  if (fields.every(f => f.ok)) {
    return "ok";
  }
  return "missing";
}

function itemFromFields(
  filePath: string,
  fields: ClientConfigField[],
  options?: {
    baseUrlKey?: string;
    hasInvalidBaseType?: boolean;
    message?: string;
    currentValue?: string;
    customHeaders?: Record<string, string>;
    expectedCustomHeaders?: Record<string, string>;
    modelProvider?: string;
    model?: string;
    apiKeyName?: string;
    apiKeySealed?: boolean;
  }
): ClientConfigItem {
  const status = resolveStatusFromFields(fields, {
    baseUrlKey: options?.baseUrlKey,
    hasInvalidBaseType: options?.hasInvalidBaseType,
  });
  return {
    status,
    filePath: redactHomeInPath(filePath),
    fields,
    ...(options?.currentValue !== undefined ? { currentValue: options.currentValue } : {}),
    ...(options?.customHeaders !== undefined ? { customHeaders: options.customHeaders } : {}),
    ...(options?.expectedCustomHeaders !== undefined
      ? { expectedCustomHeaders: options.expectedCustomHeaders }
      : {}),
    ...(options?.modelProvider !== undefined ? { modelProvider: options.modelProvider } : {}),
    ...(options?.model !== undefined ? { model: options.model } : {}),
    ...(options?.message !== undefined ? { message: options.message } : {}),
    ...(options?.apiKeyName ? { apiKeyName: options.apiKeyName } : {}),
    ...(options?.apiKeySealed ? { apiKeySealed: true } : {}),
  };
}

/** Optional Claude Code env overrides (CCRelay modelMap usually enough). */
export interface ClaudeDefaultModels {
  fable?: string;
  opus?: string;
  sonnet?: string;
  haiku?: string;
  fableDescription?: string;
  opusDescription?: string;
  sonnetDescription?: string;
  haikuDescription?: string;
  fableCapabilities?: string;
  opusCapabilities?: string;
  sonnetCapabilities?: string;
  haikuCapabilities?: string;
}

export const CLAUDE_CODE_MODEL_CAPABILITIES = [
  "effort",
  "xhigh_effort",
  "max_effort",
  "thinking",
  "adaptive_thinking",
  "interleaved_thinking",
] as const;

const CLAUDE_DEFAULT_MODEL_ENV_KEYS: Array<{
  field: keyof ClaudeDefaultModels;
  envKey: string;
  capabilities?: boolean;
}> = [
  { field: "fable", envKey: "ANTHROPIC_DEFAULT_FABLE_MODEL" },
  { field: "opus", envKey: "ANTHROPIC_DEFAULT_OPUS_MODEL" },
  { field: "sonnet", envKey: "ANTHROPIC_DEFAULT_SONNET_MODEL" },
  { field: "haiku", envKey: "ANTHROPIC_DEFAULT_HAIKU_MODEL" },
  { field: "fableDescription", envKey: "ANTHROPIC_DEFAULT_FABLE_MODEL_DESCRIPTION" },
  { field: "opusDescription", envKey: "ANTHROPIC_DEFAULT_OPUS_MODEL_DESCRIPTION" },
  { field: "sonnetDescription", envKey: "ANTHROPIC_DEFAULT_SONNET_MODEL_DESCRIPTION" },
  { field: "haikuDescription", envKey: "ANTHROPIC_DEFAULT_HAIKU_MODEL_DESCRIPTION" },
  {
    field: "fableCapabilities",
    envKey: "ANTHROPIC_DEFAULT_FABLE_MODEL_SUPPORTED_CAPABILITIES",
    capabilities: true,
  },
  {
    field: "opusCapabilities",
    envKey: "ANTHROPIC_DEFAULT_OPUS_MODEL_SUPPORTED_CAPABILITIES",
    capabilities: true,
  },
  {
    field: "sonnetCapabilities",
    envKey: "ANTHROPIC_DEFAULT_SONNET_MODEL_SUPPORTED_CAPABILITIES",
    capabilities: true,
  },
  {
    field: "haikuCapabilities",
    envKey: "ANTHROPIC_DEFAULT_HAIKU_MODEL_SUPPORTED_CAPABILITIES",
    capabilities: true,
  },
];

export const CLAUDE_CODE_MODEL_ENV_KEYS = CLAUDE_DEFAULT_MODEL_ENV_KEYS.map(item => item.envKey);

export interface CodexAvailableModel {
  id: string;
  displayName: string;
  protocol?: ProviderType;
}

export interface CodexVisionConfig {
  inherit?: boolean;
  all: boolean;
  modelIds: string[];
}

export interface CodexExcludeConfig {
  protocols: ProviderType[];
  modelIds: string[];
}

export interface ClientConfigGetResponse {
  expectedAnthropicBase: string;
  expectedCodexBaseUrl: string;
  port: number;
  apiKeysEnabled: boolean;
  apiKeys: Array<{
    id: string;
    name: string;
    enabled: boolean;
    allowAllProviders: boolean;
    providers: string[];
  }>;
  claudeDesktop: ClientConfigItem | null;
  claudeCode: ClientConfigItem;
  codex: ClientConfigItem;
  /** Models from the current provider for Codex Apply / Configure model UI */
  codexAvailableModels: CodexAvailableModel[];
  /** Image-input selection written into the Codex catalog. `all` is the default. */
  codexVision: CodexVisionConfig;
  /** Protocols and model ids omitted from the Codex catalog. */
  codexExclude: CodexExcludeConfig;
  /** Model listed first in the Codex catalog; empty when the default order is used. */
  codexPrimaryModel: string;
  /** Parsed from settings.json env when file is readable */
  claudeDefaultModels: ClaudeDefaultModels;
  claudeDesktopBundles: ClaudeDesktopBundleVersions;
  claudeCli: ClaudeCliVersionInfo;
}

/** localhost / 127.0.0.1 / ::1, matching port, and `/anthropic` prefix (Anthropic Messages API base_url) */
export function isLocalProxyAnthropicBase(urlStr: string, port: number): boolean {
  const t = urlStr.trim();
  if (!t) {
    return false;
  }
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return false;
  }
  const h = u.hostname;
  if (h !== "localhost" && h !== "127.0.0.1" && h !== "[::1]" && h !== "::1") {
    return false;
  }
  const p = u.port ? parseInt(u.port, 10) : u.protocol === "https:" ? 443 : 80;
  if (p !== port) {
    return false;
  }
  return u.pathname === "/anthropic" || u.pathname === "/anthropic/";
}

/** localhost / 127.0.0.1 / ::1, matching port, and `/openai` prefix (Codex/OpenAI-compatible base_url) */
export function isLocalProxyCodexBase(urlStr: string, port: number): boolean {
  const t = urlStr.trim();
  if (!t) {
    return false;
  }
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return false;
  }
  const h = u.hostname;
  if (h !== "localhost" && h !== "127.0.0.1" && h !== "[::1]" && h !== "::1") {
    return false;
  }
  const p = u.port ? parseInt(u.port, 10) : u.protocol === "https:" ? 443 : 80;
  if (p !== port) {
    return false;
  }
  return u.pathname === "/openai" || u.pathname === "/openai/";
}

export const CCRELAY_CLIENT_KEY_PLACEHOLDER = "ccrelay_apikey_placehold_do_not_need_to_setup_here";

export const CLAUDE_DESKTOP_SEALED_PREFIX = "__sealed__:v1:";
/** Shown instead of the ciphertext Claude Desktop writes over the gateway key. */
export const CLAUDE_DESKTOP_SEALED_DISPLAY = "(sealed by Claude Desktop)";

export interface ClientConfigApiKeyContext {
  enabled: boolean;
  keys: Array<{ id?: string; name?: string; key: string; enabled: boolean }>;
  /** Key id CCRelay last wrote into Claude Desktop. Used when Desktop has sealed the value. */
  claudeDesktopApiKeyId?: string;
}

function clientApiKeyContextFromConfig(
  apiKeys: ApiKeysConfig | undefined,
  claudeDesktopApiKeyId?: string
): ClientConfigApiKeyContext {
  return {
    enabled: apiKeys?.enabled === true,
    keys: (apiKeys?.keys ?? []).map(k => ({
      id: k.id,
      name: k.name,
      key: k.key,
      enabled: k.enabled,
    })),
    ...(claudeDesktopApiKeyId ? { claudeDesktopApiKeyId } : {}),
  };
}

export function isClaudeDesktopSealedApiKey(value: unknown): boolean {
  return typeof value === "string" && value.trimStart().startsWith(CLAUDE_DESKTOP_SEALED_PREFIX);
}

function enabledKeyById(
  ctx: ClientConfigApiKeyContext | undefined,
  id: string | undefined
): { id?: string; name?: string; key: string; enabled: boolean } | undefined {
  if (!ctx || !id) {
    return undefined;
  }
  return ctx.keys.find(k => k.id === id && k.enabled);
}

function enabledKeyBySecret(
  ctx: ClientConfigApiKeyContext | undefined,
  token: unknown
): { id?: string; name?: string; key: string; enabled: boolean } | undefined {
  if (!ctx || typeof token !== "string") {
    return undefined;
  }
  const trimmed = token.trim();
  return ctx.keys.find(k => k.enabled && k.key === trimmed);
}

function plaintextApiKeyInfo(
  token: unknown,
  ctx: ClientConfigApiKeyContext | undefined
): { apiKeyName?: string } {
  if (!ctx?.enabled) {
    return {};
  }
  const match = enabledKeyBySecret(ctx, token);
  return match?.name ? { apiKeyName: match.name } : {};
}

function desktopApiKeyDisplay(
  value: unknown,
  ctx: ClientConfigApiKeyContext | undefined
): string | undefined {
  if (ctx?.enabled && isClaudeDesktopSealedApiKey(value)) {
    return CLAUDE_DESKTOP_SEALED_DISPLAY;
  }
  return ctx?.enabled ? maskedClientSecret(value) : formatScalarFieldValue(value);
}

function desktopApiKeyOk(value: unknown, ctx: ClientConfigApiKeyContext | undefined): boolean {
  if (!ctx?.enabled) {
    return tokenMatchesEnabledApiKey(value, ctx);
  }
  if (isClaudeDesktopSealedApiKey(value)) {
    return Boolean(enabledKeyById(ctx, ctx.claudeDesktopApiKeyId));
  }
  return tokenMatchesEnabledApiKey(value, ctx);
}

function desktopApiKeyInfo(
  value: unknown,
  ctx: ClientConfigApiKeyContext | undefined
): { apiKeyName?: string; apiKeySealed?: boolean } {
  if (!ctx?.enabled) {
    return {};
  }
  if (isClaudeDesktopSealedApiKey(value)) {
    const recorded = enabledKeyById(ctx, ctx.claudeDesktopApiKeyId);
    return {
      apiKeySealed: true,
      ...(recorded?.name ? { apiKeyName: recorded.name } : {}),
    };
  }
  return plaintextApiKeyInfo(value, ctx);
}

const CLIENT_KEY_PLACEHOLDERS = new Set<string>([CCRELAY_CLIENT_KEY_PLACEHOLDER, "1"]);

/** Classify a client config for the API-key reminder. Sealed values are not judged. */
export function classifyClientApiKeySetup(
  configured: boolean,
  token: unknown,
  ctx: ClientConfigApiKeyContext | undefined
): ClientApiKeySetup | undefined {
  if (!ctx?.enabled) {
    return undefined;
  }
  if (!configured) {
    return "not_configured";
  }
  if (isClaudeDesktopSealedApiKey(token)) {
    return "sealed";
  }
  if (typeof token !== "string" || !token.trim() || CLIENT_KEY_PLACEHOLDERS.has(token.trim())) {
    return "missing_key";
  }
  if (ctx.keys.some(key => key.enabled && key.key === token.trim())) {
    return "valid_key";
  }
  return "invalid_key";
}

function withApiKeySetup(
  item: ClientConfigItem,
  ctx: ClientConfigApiKeyContext | undefined,
  baseUrlKey: string,
  token: unknown
): ClientConfigItem {
  const setup = classifyClientApiKeySetup(
    Boolean(item.fields.find(field => field.key === baseUrlKey)?.ok),
    token,
    ctx
  );
  return setup ? { ...item, apiKeySetup: setup } : item;
}

function tokenMatchesEnabledApiKey(
  token: unknown,
  ctx: ClientConfigApiKeyContext | undefined
): boolean {
  if (!ctx?.enabled) {
    return isNonEmptyScalar(token);
  }
  if (typeof token !== "string") {
    return false;
  }
  const trimmed = token.trim();
  if (!trimmed || trimmed === CCRELAY_CLIENT_KEY_PLACEHOLDER || trimmed === "1") {
    return false;
  }
  return ctx.keys.some(k => k.enabled && k.key === trimmed);
}

function maskedClientSecret(value: unknown): string | undefined {
  const raw = formatScalarFieldValue(value);
  if (raw === undefined) {
    return undefined;
  }
  return maskApiKeyValue(raw);
}

/* eslint-disable @typescript-eslint/naming-convention -- Claude Code settings.json env object keys */
function buildClaudeDefaultEnv(
  port: number,
  authToken: string = CCRELAY_CLIENT_KEY_PLACEHOLDER
): Record<string, string | number> {
  return {
    ANTHROPIC_AUTH_TOKEN: authToken,
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}/anthropic`,
    API_TIMEOUT_MS: "3000000",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: 1,
  };
}

function isNonEmptyScalar(v: unknown): boolean {
  if (v === undefined || v === null) {
    return false;
  }
  if (typeof v === "string") {
    return v.trim() !== "";
  }
  if (typeof v === "number" || typeof v === "boolean") {
    return true;
  }
  return false;
}

function isTruthyEnvFlag(v: unknown): boolean {
  if (v === true || v === 1) {
    return true;
  }
  if (typeof v === "string") {
    const t = v.trim().toLowerCase();
    return t === "1" || t === "true";
  }
  return false;
}

function isPositiveNumericString(v: unknown): boolean {
  if (v === undefined || v === null) {
    return false;
  }
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.trim()) : NaN;
  return Number.isFinite(n) && n > 0;
}

function findHeaderValueCaseInsensitive(
  headers: Record<string, string>,
  canonicalKey: string
): string | undefined {
  const target = canonicalKey.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return String(v);
    }
  }
  return undefined;
}

export function buildClaudeCodeFields(
  env: Record<string, unknown> | undefined,
  port: number,
  apiKeyCtx?: ClientConfigApiKeyContext
): ClientConfigField[] {
  const baseUrlRaw = env?.ANTHROPIC_BASE_URL;
  const baseUrlStr = formatScalarFieldValue(baseUrlRaw)?.trim();
  const baseOk = baseUrlStr ? isLocalProxyAnthropicBase(baseUrlStr, port) : false;
  const authToken = env?.ANTHROPIC_AUTH_TOKEN;
  const timeout = env?.API_TIMEOUT_MS;
  const disableTraffic = env?.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC;
  const keysOn = apiKeyCtx?.enabled === true;

  return [
    {
      key: "ANTHROPIC_BASE_URL",
      expected: `http://127.0.0.1:${port}/anthropic`,
      current: baseUrlStr,
      ok: baseOk,
    },
    {
      key: "ANTHROPIC_AUTH_TOKEN",
      expected: keysOn ? "(active CCRelay API key)" : "(non-empty)",
      current: keysOn ? maskedClientSecret(authToken) : formatScalarFieldValue(authToken),
      ok: tokenMatchesEnabledApiKey(authToken, apiKeyCtx),
    },
    {
      key: "API_TIMEOUT_MS",
      expected: "(positive number)",
      current: formatScalarFieldValue(timeout),
      ok: isPositiveNumericString(timeout),
    },
    {
      key: "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
      expected: "(truthy)",
      current: formatScalarFieldValue(disableTraffic),
      ok: isTruthyEnvFlag(disableTraffic),
    },
  ];
}

export function getClaudeCodeEnvGaps(
  env: Record<string, unknown> | undefined,
  port: number,
  apiKeyCtx?: ClientConfigApiKeyContext
): string[] {
  return buildClaudeCodeFields(env, port, apiKeyCtx)
    .filter(f => !f.ok)
    .map(f => f.key);
}
/* eslint-enable @typescript-eslint/naming-convention */

function readEnvString(env: Record<string, unknown>, key: string): string | undefined {
  const v = env[key];
  if (v === undefined || v === null) {
    return undefined;
  }
  if (typeof v === "string" || typeof v === "number") {
    return String(v);
  }
  return undefined;
}

export function normalizeClaudeModelCapabilities(value: string): string {
  const selected = new Set(
    value
      .split(",")
      .map(part => part.trim())
      .filter(Boolean)
  );
  return CLAUDE_CODE_MODEL_CAPABILITIES.filter(cap => selected.has(cap)).join(",");
}

export function readClaudeDefaultModelsFromEnv(env: Record<string, unknown>): ClaudeDefaultModels {
  const models: ClaudeDefaultModels = {};
  for (const item of CLAUDE_DEFAULT_MODEL_ENV_KEYS) {
    const value = readEnvString(env, item.envKey);
    if (value !== undefined) {
      models[item.field] = value;
    }
  }
  return models;
}

export function applyClaudeDefaultModelsToEnv(
  env: Record<string, unknown>,
  models: ClaudeDefaultModels
): Record<string, unknown> {
  const next = { ...env };
  for (const item of CLAUDE_DEFAULT_MODEL_ENV_KEYS) {
    const value = models[item.field];
    if (value === undefined) {
      continue;
    }
    const trimmed = String(value).trim();
    const stored = item.capabilities ? normalizeClaudeModelCapabilities(trimmed) : trimmed;
    if (stored === "") {
      delete next[item.envKey];
    } else {
      next[item.envKey] = stored;
    }
  }
  return next;
}

export function removeClaudeCodeModelEnvKeys(env: Record<string, unknown>): number {
  let removed = 0;
  for (const key of CLAUDE_CODE_MODEL_ENV_KEYS) {
    if (key in env) {
      delete env[key];
      removed++;
    }
  }
  return removed;
}

function readClaudeDefaultModelsFromFile(claudePath: string): ClaudeDefaultModels {
  if (!fs.existsSync(claudePath)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(claudePath, "utf-8");
    const parsed = JSON.parse(raw) as { env?: Record<string, unknown> };
    return readClaudeDefaultModelsFromEnv(parsed.env || {});
  } catch {
    return {};
  }
}

export const CODEX_DEFAULT_MODEL = "gpt-5.4-mini";

function buildCodexTemplate(port: number, model: string, apiKey?: string): string {
  const bearerLine = apiKey ? `experimental_bearer_token = "${apiKey}"\n` : "";
  return `# Generated by CCRelay dashboard — Codex -> local proxy
model = "${model}"
model_provider = "ccrelay"
model_catalog_json = "${CCRELAY_CODEX_MODEL_CATALOG_FILENAME}"

[model_providers.ccrelay]
name = "CCRelay"
base_url = "http://127.0.0.1:${port}/openai"
${bearerLine}`;
}

/**
 * Point Codex at CCRelay without replacing the rest of config.toml.
 * Updates model, model_provider, model_catalog_json, and [model_providers.ccrelay].
 */
export function patchCodexConfigContent(
  existing: string,
  port: number,
  model: string,
  apiKey?: string
): string {
  if (!existing.trim()) {
    return buildCodexTemplate(port, model, apiKey);
  }
  const baseUrl = `http://127.0.0.1:${port}/openai`;
  const lines = existing.split(/\r?\n/);
  let section = "";
  let sawModel = false;
  let sawProvider = false;
  let sawCatalog = false;
  let sawCcrelaySection = false;
  let sawName = false;
  let sawBase = false;
  let sawBearer = false;
  const out = lines.map(line => {
    const trimmed = line.trim();
    const sectionMatch = trimmed.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1];
      if (section === "model_providers.ccrelay") {
        sawCcrelaySection = true;
      }
      return line;
    }
    if (!section) {
      if (/^\s*model\s*=/.test(line)) {
        sawModel = true;
        return `model = "${model}"`;
      }
      if (/^\s*model_provider\s*=/.test(line)) {
        sawProvider = true;
        return `model_provider = "ccrelay"`;
      }
      if (/^\s*model_catalog_json\s*=/.test(line)) {
        sawCatalog = true;
        return `model_catalog_json = "${CCRELAY_CODEX_MODEL_CATALOG_FILENAME}"`;
      }
      return line;
    }
    if (section === "model_providers.ccrelay") {
      if (/^\s*name\s*=/.test(line)) {
        sawName = true;
        return `name = "CCRelay"`;
      }
      if (/^\s*base_url\s*=/.test(line)) {
        sawBase = true;
        return `base_url = "${baseUrl}"`;
      }
      if (apiKey && /^\s*experimental_bearer_token\s*=/.test(line)) {
        sawBearer = true;
        return `experimental_bearer_token = "${apiKey}"`;
      }
    }
    return line;
  });

  const topInserts: string[] = [];
  if (!sawModel) {
    topInserts.push(`model = "${model}"`);
  }
  if (!sawProvider) {
    topInserts.push(`model_provider = "ccrelay"`);
  }
  if (!sawCatalog) {
    topInserts.push(`model_catalog_json = "${CCRELAY_CODEX_MODEL_CATALOG_FILENAME}"`);
  }
  if (topInserts.length > 0) {
    const firstSection = out.findIndex(line => /^\s*\[/.test(line));
    const at = firstSection >= 0 ? firstSection : out.length;
    const block = firstSection >= 0 ? [...topInserts, ""] : topInserts;
    out.splice(at, 0, ...block);
  }

  if (!sawCcrelaySection) {
    if (out.length > 0 && out[out.length - 1] !== "") {
      out.push("");
    }
    out.push("[model_providers.ccrelay]", `name = "CCRelay"`, `base_url = "${baseUrl}"`);
    if (apiKey) {
      out.push(`experimental_bearer_token = "${apiKey}"`);
    }
  } else if (!sawName || !sawBase || (apiKey && !sawBearer)) {
    const header = out.findIndex(line => /^\s*\[model_providers\.ccrelay\]\s*$/.test(line));
    const inserts: string[] = [];
    if (!sawName) {
      inserts.push(`name = "CCRelay"`);
    }
    if (!sawBase) {
      inserts.push(`base_url = "${baseUrl}"`);
    }
    if (apiKey && !sawBearer) {
      inserts.push(`experimental_bearer_token = "${apiKey}"`);
    }
    out.splice(header + 1, 0, ...inserts);
  }

  const joined = out.join("\n");
  return existing.endsWith("\n") || existing.endsWith("\r\n") ? `${joined}\n` : joined;
}

/**
 * Replace only experimental_bearer_token inside [model_providers.ccrelay].
 * Returns undefined when that section is missing.
 */
export function patchCodexBearerTokenOnly(existing: string, apiKey: string): string | undefined {
  if (!existing.trim()) {
    return undefined;
  }
  const lines = existing.split(/\r?\n/);
  let section = "";
  let sawCcrelaySection = false;
  let sawBearer = false;
  const out = lines.map(line => {
    const trimmed = line.trim();
    const sectionMatch = trimmed.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1];
      if (section === "model_providers.ccrelay") {
        sawCcrelaySection = true;
      }
      return line;
    }
    if (section === "model_providers.ccrelay" && /^\s*experimental_bearer_token\s*=/.test(line)) {
      sawBearer = true;
      return `experimental_bearer_token = "${apiKey}"`;
    }
    return line;
  });
  if (!sawCcrelaySection) {
    return undefined;
  }
  if (!sawBearer) {
    const header = out.findIndex(line => /^\s*\[model_providers\.ccrelay\]\s*$/.test(line));
    out.splice(header + 1, 0, `experimental_bearer_token = "${apiKey}"`);
  }
  const joined = out.join("\n");
  return existing.endsWith("\n") || existing.endsWith("\r\n") ? `${joined}\n` : joined;
}

/* eslint-disable @typescript-eslint/naming-convention -- Claude Code settings.json env keys */
export function claudeCodeReadyForApiKeyWrite(
  root: Record<string, unknown> | undefined,
  port: number
): boolean {
  const env = root?.env;
  if (!env || typeof env !== "object" || Array.isArray(env)) {
    return false;
  }
  const base = (env as Record<string, unknown>).ANTHROPIC_BASE_URL;
  return typeof base === "string" && isLocalProxyAnthropicBase(base, port);
}

export function patchClaudeCodeAuthTokenOnly(
  root: Record<string, unknown>,
  apiKey: string
): Record<string, unknown> {
  const env =
    root.env && typeof root.env === "object" && !Array.isArray(root.env)
      ? (root.env as Record<string, unknown>)
      : {};
  return { ...root, env: { ...env, ANTHROPIC_AUTH_TOKEN: apiKey } };
}
/* eslint-enable @typescript-eslint/naming-convention */

export function codexReadyForApiKeyWrite(raw: string, port: number): boolean {
  if (!raw.trim()) {
    return false;
  }
  const toml = parseTomlLite(raw);
  const baseUrl = toml.sections["model_providers.ccrelay"]?.base_url;
  return toml.top.model_provider === "ccrelay" && isLocalProxyCodexBase(baseUrl ?? "", port);
}

export function claudeDesktopReadyForApiKeyWrite(
  config: Record<string, unknown> | undefined,
  port: number
): boolean {
  const base = config?.inferenceGatewayBaseUrl;
  return typeof base === "string" && isLocalProxyAnthropicBase(base, port);
}

export function patchClaudeDesktopApiKeyOnly(
  config: Record<string, unknown>,
  apiKey: string
): Record<string, unknown> {
  return { ...config, inferenceGatewayApiKey: apiKey };
}

/** Initialize missing entries for configured providers, including inactive ones.
 * Never change TOML on startup or when only editing metadata. */
export async function refreshModelProfiles(
  server: ProxyServer,
  mode: "startup" | "read" | "save",
  update?: ReturnType<typeof profileUpdate.parse>
): Promise<ModelProfilesResponse> {
  const catalog = server.getModelCatalog();
  if (catalog.isEnabled()) {
    await catalog.ensureReady();
  }
  const config = server.getConfig();
  const provider = server.getRouter().getCurrentProvider();
  const smart = catalog.isEnabled();
  const file = CODEX_CONFIG();
  const top = fs.existsSync(file) ? parseTomlLite(fs.readFileSync(file, "utf8")).top : {};
  const owned =
    top.model_provider === "ccrelay" &&
    top.model_catalog_json &&
    path.resolve(path.dirname(file), top.model_catalog_json) === codexModelCatalogPath();
  const fallback = owned ? top.model : undefined;
  const active = currentProviderModels(server, fallback);
  const routes = active.flatMap(m => (m.identity ? [{ ...m.identity, slug: m.slug }] : []));
  const all = Object.values(config.providers).flatMap(p =>
    collectCodexModelsFromProvider(p).flatMap(m => (m.identity ? [m.identity] : []))
  );
  const profiles = loadModelProfiles([...all, ...routes], undefined, update);
  if (
    mode !== "read" &&
    owned &&
    active.length &&
    (smart ? catalog.getAll().length > 0 : !!provider)
  ) {
    writeCodexModelCatalog(active);
  }
  const numeric = (s?: string) => {
    const n = Number(s?.split("#")[0].replace(/_/g, ""));
    return Number.isSafeInteger(n) && n > 0 ? n : undefined;
  };
  return {
    profiles: [...profiles.values()],
    connections: Object.fromEntries(
      Object.values(config.providers).map(p => [p.id, modelConnection(p)])
    ),
    routes,
    providerId: smart ? undefined : provider?.id,
    toml: {
      contextWindow: numeric(top.model_context_window),
      autoCompactTokenLimit: numeric(top.model_auto_compact_token_limit),
    },
  };
}

export async function handleModelProfiles(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  if (!serverInstance) {
    return sendJson(res, 503, { error: "Server not ready" });
  }
  if (req.method === "POST") {
    const result = profileUpdate.safeParse(await parseJsonBody(req).catch(() => null));
    if (!result.success) {
      return sendJson(res, 400, { error: "Invalid model settings" });
    }
    const { providerId } = result.data;
    if (
      providerId !== "smart-routing" &&
      !Object.prototype.hasOwnProperty.call(serverInstance.getConfig().providers, providerId)
    ) {
      return sendJson(res, 400, { error: "Unknown provider" });
    }
    return sendJson(res, 200, await refreshModelProfiles(serverInstance, "save", result.data));
  }
  sendJson(res, 200, await refreshModelProfiles(serverInstance, "read"));
}

function currentProviderModels(
  server: ProxyServer,
  fallbackModel?: string
): CodexCatalogModelRef[] {
  const catalog = server.getModelCatalog();
  if (catalog.isEnabled()) {
    return collectCodexModelsFromSmartRouting(catalog.getAll(), fallbackModel, {
      providers: server.getConfig().providers,
      includeProviderPrefix: server.getConfig().smartRoutingConfig?.catalogProviderPrefix !== false,
    });
  }
  return collectCodexModelsFromProvider(server.getRouter().getCurrentProvider(), fallbackModel);
}

async function resolveCurrentProviderModels(
  fallbackModel?: string
): Promise<CodexCatalogModelRef[]> {
  if (!serverInstance) {
    return [];
  }
  const catalog = serverInstance.getModelCatalog();
  if (catalog.isEnabled()) {
    await catalog.ensureReady();
  }
  return currentProviderModels(serverInstance, fallbackModel);
}

async function writeCatalogForCurrentProvider(
  fallbackModel?: string,
  vision?: CodexCatalogVision,
  exclude?: CodexCatalogExclude,
  primaryModelId?: string
): Promise<CodexCatalogModelRef[]> {
  const models = await resolveCurrentProviderModels(fallbackModel);
  if (models.length > 0) {
    writeCodexModelCatalog(models, undefined, vision, exclude, primaryModelId);
  }
  return models;
}

type ParsedTomlLite = {
  top: Record<string, string>;
  sections: Record<string, Record<string, string>>;
};

/** Minimal TOML parse for key = value and [table] (Codex config shape). */
export function parseTomlLite(content: string): ParsedTomlLite {
  const top: Record<string, string> = {};
  const sections: Record<string, Record<string, string>> = {};
  let current = "";
  for (const line of content.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) {
      continue;
    }
    const section = t.match(/^\[([^\]]+)\]$/);
    if (section) {
      current = section[1];
      continue;
    }
    const eq = t.indexOf("=");
    if (eq === -1) {
      continue;
    }
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (current) {
      if (!sections[current]) {
        sections[current] = {};
      }
      sections[current][key] = val;
    } else {
      top[key] = val;
    }
  }
  return { top, sections };
}

function detectClaude(
  claudePath: string,
  port: number,
  apiKeyCtx?: ClientConfigApiKeyContext
): ClientConfigItem {
  const filePath = claudePath;
  if (!fs.existsSync(claudePath)) {
    return withApiKeySetup(
      itemFromFields(filePath, buildClaudeCodeFields(undefined, port, apiKeyCtx), {
        baseUrlKey: "ANTHROPIC_BASE_URL",
      }),
      apiKeyCtx,
      "ANTHROPIC_BASE_URL",
      undefined
    );
  }
  const raw = fs.readFileSync(claudePath, "utf-8");
  let parsed: { env?: Record<string, unknown> };
  try {
    parsed = JSON.parse(raw) as { env?: Record<string, unknown> };
  } catch {
    return withApiKeySetup(
      {
        status: "invalid",
        filePath: redactHomeInPath(filePath),
        fields: [],
        message: "Invalid JSON",
      },
      apiKeyCtx,
      "ANTHROPIC_BASE_URL",
      undefined
    );
  }

  const env = parsed.env;
  const base = env?.ANTHROPIC_BASE_URL;
  const baseStr =
    base === undefined || base === null
      ? undefined
      : typeof base === "string" || typeof base === "number"
        ? String(base).trim()
        : undefined;

  const fields = buildClaudeCodeFields(env, port, apiKeyCtx);
  const keyInfo = plaintextApiKeyInfo(env?.ANTHROPIC_AUTH_TOKEN, apiKeyCtx);

  const token = env?.ANTHROPIC_AUTH_TOKEN;
  const finish = (item: ClientConfigItem) =>
    withApiKeySetup(item, apiKeyCtx, "ANTHROPIC_BASE_URL", token);

  if (baseStr === undefined) {
    if (base !== undefined && base !== null) {
      return finish(
        itemFromFields(filePath, fields, {
          baseUrlKey: "ANTHROPIC_BASE_URL",
          hasInvalidBaseType: true,
          currentValue: JSON.stringify(base),
          message: "ANTHROPIC_BASE_URL must be a string",
          ...keyInfo,
        })
      );
    }
    return finish(
      itemFromFields(filePath, fields, {
        baseUrlKey: "ANTHROPIC_BASE_URL",
        message: "ANTHROPIC_BASE_URL not set in env",
        ...keyInfo,
      })
    );
  }

  if (baseStr === "") {
    return finish(
      itemFromFields(filePath, fields, {
        baseUrlKey: "ANTHROPIC_BASE_URL",
        message: "ANTHROPIC_BASE_URL not set in env",
        ...keyInfo,
      })
    );
  }

  return finish(
    itemFromFields(filePath, fields, {
      baseUrlKey: "ANTHROPIC_BASE_URL",
      currentValue: baseStr,
      ...keyInfo,
    })
  );
}

export function buildCodexFields(
  toml: ParsedTomlLite,
  port: number,
  availableModelIds?: readonly string[],
  apiKeyCtx?: ClientConfigApiKeyContext
): ClientConfigField[] {
  const expectedBase = `http://127.0.0.1:${port}/openai`;
  const modelProvider = toml.top.model_provider;
  const model = toml.top.model?.trim() || undefined;
  const baseUrl = modelProvider
    ? toml.sections[`model_providers.${modelProvider}`]?.base_url
    : undefined;
  const catalogJson = toml.top.model_catalog_json;
  const catalogOk =
    isCcrelayCatalogPointer(catalogJson) && catalogFileExists(path.dirname(CODEX_CONFIG()));
  const bearer = modelProvider
    ? toml.sections[`model_providers.${modelProvider}`]?.experimental_bearer_token
    : undefined;
  const keysOn = apiKeyCtx?.enabled === true;

  const available =
    availableModelIds && availableModelIds.length > 0
      ? new Set(availableModelIds.map(id => id.trim()).filter(Boolean))
      : null;
  const modelOk = available ? Boolean(model && available.has(model)) : Boolean(model);
  const modelExpected = available ? "(current provider models)" : "(any non-empty)";

  return [
    {
      key: "model_provider",
      expected: "ccrelay",
      current: modelProvider,
      ok: modelProvider === "ccrelay",
    },
    {
      key: "model_providers.ccrelay.base_url",
      expected: expectedBase,
      current: baseUrl,
      ok: baseUrl ? isLocalProxyCodexBase(baseUrl, port) : false,
    },
    {
      key: "model",
      expected: modelExpected,
      current: model,
      ok: modelOk,
    },
    {
      key: "model_catalog_json",
      expected: CCRELAY_CODEX_MODEL_CATALOG_FILENAME,
      current: catalogJson,
      ok: catalogOk,
    },
    ...(keysOn
      ? [
          {
            key: "model_providers.ccrelay.experimental_bearer_token",
            expected: "(active CCRelay API key)",
            current: maskedClientSecret(bearer),
            ok: tokenMatchesEnabledApiKey(bearer, apiKeyCtx),
          },
        ]
      : []),
  ];
}

function detectCodex(
  codexPath: string,
  port: number,
  availableModelIds?: readonly string[],
  apiKeyCtx?: ClientConfigApiKeyContext
): ClientConfigItem {
  const filePath = codexPath;
  if (!fs.existsSync(codexPath)) {
    return withApiKeySetup(
      itemFromFields(
        filePath,
        buildCodexFields({ top: {}, sections: {} }, port, availableModelIds, apiKeyCtx),
        {
          baseUrlKey: "model_providers.ccrelay.base_url",
        }
      ),
      apiKeyCtx,
      "model_providers.ccrelay.base_url",
      undefined
    );
  }
  const raw = fs.readFileSync(codexPath, "utf-8");
  const toml = parseTomlLite(raw);
  const modelProvider = toml.top.model_provider;
  const model = toml.top.model;
  const fields = buildCodexFields(toml, port, availableModelIds, apiKeyCtx);
  const baseUrl = modelProvider
    ? toml.sections[`model_providers.${modelProvider}`]?.base_url
    : undefined;
  const bearer = modelProvider
    ? toml.sections[`model_providers.${modelProvider}`]?.experimental_bearer_token
    : undefined;

  return withApiKeySetup(
    itemFromFields(filePath, fields, {
      baseUrlKey: "model_providers.ccrelay.base_url",
      currentValue: baseUrl,
      modelProvider,
      model,
      ...plaintextApiKeyInfo(bearer, apiKeyCtx),
    }),
    apiKeyCtx,
    "model_providers.ccrelay.base_url",
    bearer
  );
}

interface ClaudeDesktopMeta {
  appliedId: string;
  entries: Array<{ id: string; name: string }>;
}

function readClaudeDesktopMeta(dir: string): ClaudeDesktopMeta | null {
  const metaPath = path.join(dir, "configLibrary", "_meta.json");
  if (!fs.existsSync(metaPath)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(metaPath, "utf-8");
    const parsed = JSON.parse(raw) as ClaudeDesktopMeta;
    if (typeof parsed.appliedId === "string" && parsed.appliedId.trim()) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function readClaudeDesktopCustomHeaders(
  parsed: Record<string, unknown>
): Record<string, string> | undefined {
  const custom = parsed.inferenceCustomHeaders;
  if (!custom || typeof custom !== "object" || Array.isArray(custom)) {
    return undefined;
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(custom as Record<string, unknown>)) {
    if (typeof value === "string" || typeof value === "number") {
      out[key] = String(value);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function expectedClaudeDesktopCustomHeaders(): Record<string, string> {
  return { [CCRELAY_MODEL_ALIAS_HEADER]: "1" };
}

export function hasExpectedClaudeDesktopCustomHeaders(
  headers: Record<string, string> | undefined
): boolean {
  if (!headers) {
    return false;
  }
  const alias = findHeaderValueCaseInsensitive(headers, CCRELAY_MODEL_ALIAS_HEADER);
  return alias !== undefined && alias.trim() !== "";
}

export function isCoworkEgressAllowed(hosts: unknown): boolean {
  return Array.isArray(hosts) && hosts.length > 0 && hosts.some(entry => String(entry) === "*");
}

export function buildClaudeDesktopFields(
  parsed: Record<string, unknown>,
  port: number,
  deploymentMode?: string,
  apiKeyCtx?: ClientConfigApiKeyContext
): ClientConfigField[] {
  const customHeaders = readClaudeDesktopCustomHeaders(parsed);

  const baseUrl = parsed.inferenceGatewayBaseUrl;
  let trimmedBase: string | undefined;
  let baseOk = false;
  if (typeof baseUrl === "string" && baseUrl.trim()) {
    trimmedBase = baseUrl.trim();
    baseOk = isLocalProxyAnthropicBase(trimmedBase, port);
  }

  const fields: ClientConfigField[] = [
    {
      key: "inferenceGatewayBaseUrl",
      expected: `http://127.0.0.1:${port}/anthropic`,
      current: trimmedBase,
      ok: baseOk,
    },
    {
      key: "inferenceProvider",
      expected: "gateway",
      current: formatScalarFieldValue(parsed.inferenceProvider),
      ok: parsed.inferenceProvider === "gateway",
    },
    {
      key: "inferenceGatewayApiKey",
      expected: apiKeyCtx?.enabled ? "(active CCRelay API key)" : "(non-empty)",
      current: desktopApiKeyDisplay(parsed.inferenceGatewayApiKey, apiKeyCtx),
      ok: desktopApiKeyOk(parsed.inferenceGatewayApiKey, apiKeyCtx),
    },
    {
      key: "coworkEgressAllowedHosts",
      expected: '(non-empty array including "*")',
      current: formatScalarFieldValue(parsed.coworkEgressAllowedHosts),
      ok: isCoworkEgressAllowed(parsed.coworkEgressAllowedHosts),
    },
    {
      key: "inferenceCustomHeaders",
      expected: "x-ccrelay-model-alias: (non-empty, key case-insensitive)",
      current: customHeaders ? JSON.stringify(customHeaders) : undefined,
      ok: hasExpectedClaudeDesktopCustomHeaders(customHeaders),
    },
    {
      key: "inferenceGatewayHeaders",
      expected: "(absent)",
      current:
        parsed.inferenceGatewayHeaders === undefined
          ? undefined
          : formatScalarFieldValue(parsed.inferenceGatewayHeaders),
      ok: parsed.inferenceGatewayHeaders === undefined,
    },
    {
      key: "disableEssentialTelemetry",
      expected: "true",
      current: formatScalarFieldValue(parsed.disableEssentialTelemetry),
      ok: parsed.disableEssentialTelemetry === true,
    },
    {
      key: "disableNonessentialTelemetry",
      expected: "true",
      current: formatScalarFieldValue(parsed.disableNonessentialTelemetry),
      ok: parsed.disableNonessentialTelemetry === true,
    },
    {
      key: "deploymentMode",
      expected: "3p",
      current: deploymentMode,
      ok: deploymentMode === "3p",
    },
  ];

  return fields;
}

export function getClaudeDesktopConfigGaps(
  parsed: Record<string, unknown>,
  port: number,
  deploymentMode?: string,
  apiKeyCtx?: ClientConfigApiKeyContext
): { baseOk: boolean; trimmedBase?: string; gaps: string[] } {
  const fields = buildClaudeDesktopFields(parsed, port, deploymentMode, apiKeyCtx);
  const baseField = fields.find(f => f.key === "inferenceGatewayBaseUrl");
  return {
    baseOk: baseField?.ok ?? false,
    trimmedBase: baseField?.current,
    gaps: fields.filter(f => !f.ok).map(f => f.key),
  };
}

function readClaudeDesktopDeploymentMode(dir: string): string | undefined {
  const desktopConfigPath = path.join(dir, "claude_desktop_config.json");
  if (!fs.existsSync(desktopConfigPath)) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(desktopConfigPath, "utf-8")) as Record<
      string,
      unknown
    >;
    return typeof parsed.deploymentMode === "string" ? parsed.deploymentMode : undefined;
  } catch {
    return undefined;
  }
}

function evaluateClaudeDesktopConfig(
  configPath: string,
  parsed: Record<string, unknown>,
  port: number,
  deploymentMode?: string,
  apiKeyCtx?: ClientConfigApiKeyContext
): ClientConfigItem {
  const expectedCustomHeaders = expectedClaudeDesktopCustomHeaders();
  const customHeaders = readClaudeDesktopCustomHeaders(parsed);
  const fields = buildClaudeDesktopFields(parsed, port, deploymentMode, apiKeyCtx);
  const baseField = fields.find(f => f.key === "inferenceGatewayBaseUrl");

  return withApiKeySetup(
    itemFromFields(configPath, fields, {
      baseUrlKey: "inferenceGatewayBaseUrl",
      currentValue: baseField?.current,
      customHeaders,
      expectedCustomHeaders,
      ...desktopApiKeyInfo(parsed.inferenceGatewayApiKey, apiKeyCtx),
    }),
    apiKeyCtx,
    "inferenceGatewayBaseUrl",
    parsed.inferenceGatewayApiKey
  );
}

function detectClaudeDesktop(
  dir: string | null,
  port: number,
  apiKeyCtx?: ClientConfigApiKeyContext
): ClientConfigItem | null {
  if (!dir) {
    return null;
  }
  const filePath = path.join(dir, "configLibrary");
  const unfinished = (configPath: string) =>
    withApiKeySetup(
      itemFromFields(configPath, buildClaudeDesktopFields({}, port, undefined, apiKeyCtx), {
        baseUrlKey: "inferenceGatewayBaseUrl",
      }),
      apiKeyCtx,
      "inferenceGatewayBaseUrl",
      undefined
    );
  if (!fs.existsSync(dir)) {
    return unfinished(filePath);
  }
  const meta = readClaudeDesktopMeta(dir);
  if (!meta) {
    return unfinished(path.join(filePath, "_meta.json"));
  }
  const configPath = path.join(filePath, `${meta.appliedId}.json`);
  if (!fs.existsSync(configPath)) {
    return unfinished(configPath);
  }
  try {
    const raw = fs.readFileSync(configPath, "utf-8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const deploymentMode = readClaudeDesktopDeploymentMode(dir);
    return evaluateClaudeDesktopConfig(configPath, parsed, port, deploymentMode, apiKeyCtx);
  } catch {
    return withApiKeySetup(
      {
        status: "invalid",
        filePath: redactHomeInPath(configPath),
        fields: [],
        message: "Invalid JSON",
      },
      apiKeyCtx,
      "inferenceGatewayBaseUrl",
      undefined
    );
  }
}

/**
 * GET /ccrelay/api/client-config
 */
export async function handleGetClientConfig(
  _req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  if (!serverInstance) {
    sendJson(res, 503, { error: "Server not initialized" });
    return;
  }
  const routerConfig = serverInstance.getConfig().configValue;
  const port = routerConfig.port;
  const expectedAnthropicBase = `http://127.0.0.1:${port}/anthropic`;
  const expectedCodexBaseUrl = `http://127.0.0.1:${port}/openai`;
  const claudePath = CLAUDE_SETTINGS();
  const detectionEnabled = routerConfig.clientVersionDetection?.enabled !== false;
  const claudeCli = await detectClaudeCliVersion({ enabled: detectionEnabled });
  const availableModels = await resolveCurrentProviderModels();
  const availableModelIds = availableModels.map(m => m.slug);
  const apiKeys = serverInstance.getConfig().apiKeysConfig;
  const apiKeyCtx = clientApiKeyContextFromConfig(
    apiKeys,
    serverInstance.getConfig().getClaudeDesktopApiKeyId()
  );
  const body: ClientConfigGetResponse = {
    expectedAnthropicBase,
    expectedCodexBaseUrl,
    port,
    apiKeysEnabled: apiKeys.enabled,
    apiKeys: apiKeys.keys.map(k => ({
      id: k.id,
      name: k.name,
      enabled: k.enabled,
      allowAllProviders: k.allowAllProviders,
      providers: k.providers,
    })),
    claudeCode: detectClaude(claudePath, port, apiKeyCtx),
    codex: detectCodex(CODEX_CONFIG(), port, availableModelIds, apiKeyCtx),
    claudeDesktop: detectClaudeDesktop(claudeDesktopDir(), port, apiKeyCtx),
    codexAvailableModels: availableModels.map(m => ({
      id: m.slug,
      displayName: m.displayName,
      ...(m.protocol ? { protocol: m.protocol } : {}),
    })),
    codexVision: readCodexCatalogVision(),
    codexExclude: readCodexCatalogExclude(),
    codexPrimaryModel: readCodexCatalogPrimaryModel() ?? "",
    claudeDefaultModels: readClaudeDefaultModelsFromFile(claudePath),
    claudeDesktopBundles: scanClaudeDesktopBundles(claudeDesktopDir()),
    claudeCli,
  };
  sendJson(res, 200, body);
}

type ApplyTarget = "claudeCode" | "codex" | "claudeDesktop";

function codexExcludeFromBody(
  raw:
    | {
        protocols?: string[];
        modelIds?: string[];
      }
    | undefined
): CodexCatalogExclude | undefined {
  if (!raw) {
    return undefined;
  }
  const protocols = Array.isArray(raw.protocols)
    ? raw.protocols.filter((protocol): protocol is CodexCatalogExclude["protocols"][number] =>
        isProviderType(protocol)
      )
    : [];
  const modelIds = Array.isArray(raw.modelIds)
    ? raw.modelIds.map(id => id.trim()).filter(Boolean)
    : [];
  return { protocols, modelIds };
}

function codexVisionFromBody(
  raw:
    | {
        inherit?: boolean;
        all?: boolean;
        modelIds?: string[];
      }
    | undefined
): CodexCatalogVision | undefined {
  if (!raw) {
    return undefined;
  }
  const modelIds = Array.isArray(raw.modelIds)
    ? raw.modelIds.map(id => id.trim()).filter(Boolean)
    : [];
  return { inherit: raw.inherit === true, all: raw.all !== false, modelIds };
}

/** undefined keeps the stored value; an empty string clears it. */
function codexPrimaryModelFromBody(raw: unknown): string | undefined {
  return typeof raw === "string" ? raw.trim() : undefined;
}

/**
 * POST /ccrelay/api/client-config/apply
 * Body: { target, overwrite?, patchClaudeModelsOnly?, claudeDefaultModels? }
 */
export async function handleApplyClientConfig(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  if (!serverInstance) {
    sendJson(res, 503, { error: "Server not initialized" });
    return;
  }
  const port = serverInstance.getConfig().port;
  const claudePath = CLAUDE_SETTINGS();
  const codexPath = CODEX_CONFIG();
  const apiKeys = serverInstance.getConfig().apiKeysConfig;
  const apiKeyCtx = clientApiKeyContextFromConfig(apiKeys);
  const existingClaude = detectClaude(claudePath, port, apiKeyCtx);
  const availableModelIds = (await resolveCurrentProviderModels()).map(m => m.slug);
  const existingCodex = detectCodex(codexPath, port, availableModelIds, apiKeyCtx);

  try {
    const body = await parseJsonBody<{
      target?: ApplyTarget;
      overwrite?: boolean;
      model?: string;
      restore?: boolean;
      patchClaudeModelsOnly?: boolean;
      patchCodexModelOnly?: boolean;
      patchApiKeyOnly?: boolean;
      claudeDefaultModels?: ClaudeDefaultModels;
      codexVision?: { inherit?: boolean; all?: boolean; modelIds?: string[] };
      codexExclude?: { protocols?: string[]; modelIds?: string[] };
      codexPrimaryModel?: string;
      apiKeyId?: string;
    }>(req);
    const target = body.target;
    const overwrite = Boolean(body.overwrite);
    if (target !== "claudeCode" && target !== "codex" && target !== "claudeDesktop") {
      sendJson(res, 400, {
        status: "error",
        message: "target must be claudeCode, codex, or claudeDesktop",
      });
      return;
    }

    const resolveApplyApiKey = (): string | undefined => {
      if (!apiKeys.enabled) {
        return undefined;
      }
      const id = typeof body.apiKeyId === "string" ? body.apiKeyId.trim() : "";
      if (!id) {
        sendJson(res, 400, {
          status: "error",
          message: "apiKeyId is required when API keys are enabled",
        });
        return undefined;
      }
      const record = apiKeys.keys.find(k => k.id === id);
      if (!record || !record.enabled) {
        sendJson(res, 400, {
          status: "error",
          message: "Selected API key is missing or disabled",
        });
        return undefined;
      }
      return record.key;
    };

    // ── Restore mode: remove CCRelay-injected settings ──
    if (body.restore) {
      if (target === "claudeCode") {
        if (!fs.existsSync(claudePath)) {
          sendJson(res, 200, { status: "ok", message: "No settings.json to clean up" });
          return;
        }
        let root: Record<string, unknown>;
        try {
          root = JSON.parse(fs.readFileSync(claudePath, "utf-8")) as Record<string, unknown>;
        } catch {
          sendJson(res, 200, { status: "ok", message: "File is not valid JSON, nothing to clean" });
          return;
        }
        const env = (root.env as Record<string, unknown>) || {};
        const keysToRemove = [
          "ANTHROPIC_BASE_URL",
          "ANTHROPIC_AUTH_TOKEN",
          "API_TIMEOUT_MS",
          "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
        ];
        let removed = 0;
        for (const key of keysToRemove) {
          if (key in env) {
            delete env[key];
            removed++;
          }
        }
        removed += removeClaudeCodeModelEnvKeys(env);
        root.env = env;
        fs.writeFileSync(claudePath, `${JSON.stringify(root, null, 2)}\n`, "utf-8");
        sendJson(res, 200, {
          status: "ok",
          message: `Removed ${removed} CCRelay key(s) from ${claudePath}`,
        });
        return;
      }

      if (target === "codex") {
        if (!fs.existsSync(codexPath)) {
          sendJson(res, 200, { status: "ok", message: "No config.toml to clean up" });
          return;
        }
        const raw = fs.readFileSync(codexPath, "utf-8");
        const toml = parseTomlLite(raw);
        const provider = toml.top.model_provider;
        let lines = raw.split(/\r?\n/);
        // Remove model_provider line if it references ccrelay
        if (provider === "ccrelay") {
          lines = lines.filter(l => !/^\s*model_provider\s*=\s*"ccrelay"\s*$/.test(l));
        }
        // Remove CCRelay-owned model_catalog_json
        let content = lines.join("\n");
        content = removeOwnedCodexModelCatalogJsonField(content);
        lines = content.split(/\r?\n/);
        // Remove [model_providers.ccrelay] section
        let inSection = false;
        lines = lines.filter(l => {
          if (/^\s*\[model_providers\.ccrelay\]\s*$/.test(l)) {
            inSection = true;
            return false;
          }
          if (inSection) {
            if (/^\s*\[/.test(l)) {
              inSection = false;
              return true;
            }
            return false;
          }
          return true;
        });
        // Reset model to default
        lines = lines.map(l =>
          l.replace(/^(\s*model\s*=\s*)".*"(\s*)$/m, `$1"${CODEX_DEFAULT_MODEL}"$2`)
        );
        fs.writeFileSync(codexPath, lines.join("\n"), "utf-8");
        removeCodexModelCatalog();
        sendJson(res, 200, {
          status: "ok",
          message: `Removed CCRelay provider from ${codexPath}`,
        });
        return;
      }

      if (target === "claudeDesktop") {
        const dir = claudeDesktopDir();
        if (!dir || !fs.existsSync(dir)) {
          serverInstance.getConfig().setClaudeDesktopApiKeyId(undefined);
          sendJson(res, 200, { status: "ok", message: "No Claude-3p directory to clean up" });
          return;
        }
        const meta = readClaudeDesktopMeta(dir);
        if (meta) {
          const configPath = path.join(dir, "configLibrary", `${meta.appliedId}.json`);
          if (fs.existsSync(configPath)) {
            fs.unlinkSync(configPath);
          }
          const metaPath = path.join(dir, "configLibrary", "_meta.json");
          if (fs.existsSync(metaPath)) {
            fs.unlinkSync(metaPath);
          }
        }
        // Change deploymentMode from "3p" back to "1p"
        const desktopConfigPath = path.join(dir, "claude_desktop_config.json");
        if (fs.existsSync(desktopConfigPath)) {
          try {
            const cfg = JSON.parse(fs.readFileSync(desktopConfigPath, "utf-8")) as Record<
              string,
              unknown
            >;
            cfg.deploymentMode = "1p";
            fs.writeFileSync(desktopConfigPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf-8");
          } catch {
            // ignore invalid JSON
          }
        }
        // Remove developer_settings.json
        const devSettingsPath = path.join(dir, "developer_settings.json");
        if (fs.existsSync(devSettingsPath)) {
          fs.unlinkSync(devSettingsPath);
        }
        serverInstance.getConfig().setClaudeDesktopApiKeyId(undefined);
        sendJson(res, 200, {
          status: "ok",
          message: `Removed CCRelay config from ${dir}`,
        });
        return;
      }
    }

    if (body.patchApiKeyOnly) {
      if (!apiKeys.enabled) {
        sendJson(res, 400, {
          status: "error",
          message: "API keys are not enabled",
        });
        return;
      }
      const applyApiKey = resolveApplyApiKey();
      if (applyApiKey === undefined) {
        return;
      }
      const apiKeyId = typeof body.apiKeyId === "string" ? body.apiKeyId.trim() : "";
      const notConfigured = {
        status: "error" as const,
        message: "Client is not pointed at CCRelay. Apply CCRelay settings first.",
      };

      if (target === "claudeCode") {
        if (!fs.existsSync(claudePath)) {
          sendJson(res, 400, notConfigured);
          return;
        }
        let root: Record<string, unknown>;
        try {
          root = JSON.parse(fs.readFileSync(claudePath, "utf-8")) as Record<string, unknown>;
        } catch {
          sendJson(res, 400, notConfigured);
          return;
        }
        if (!claudeCodeReadyForApiKeyWrite(root, port)) {
          sendJson(res, 400, notConfigured);
          return;
        }
        const next = patchClaudeCodeAuthTokenOnly(root, applyApiKey);
        fs.writeFileSync(claudePath, `${JSON.stringify(next, null, 2)}\n`, "utf-8");
        sendJson(res, 200, { status: "ok", message: `Updated API key in ${claudePath}` });
        return;
      }

      if (target === "codex") {
        if (!fs.existsSync(codexPath)) {
          sendJson(res, 400, notConfigured);
          return;
        }
        const raw = fs.readFileSync(codexPath, "utf-8");
        if (!codexReadyForApiKeyWrite(raw, port)) {
          sendJson(res, 400, notConfigured);
          return;
        }
        const updated = patchCodexBearerTokenOnly(raw, applyApiKey);
        if (!updated) {
          sendJson(res, 400, notConfigured);
          return;
        }
        fs.writeFileSync(codexPath, updated, "utf-8");
        sendJson(res, 200, { status: "ok", message: `Updated API key in ${codexPath}` });
        return;
      }

      const dir = claudeDesktopDir();
      if (!dir) {
        sendJson(res, 400, {
          status: "error",
          message: "Claude Desktop configuration is not supported on this platform.",
        });
        return;
      }
      const meta = readClaudeDesktopMeta(dir);
      if (!meta) {
        sendJson(res, 400, notConfigured);
        return;
      }
      const configPath = path.join(dir, "configLibrary", `${meta.appliedId}.json`);
      if (!fs.existsSync(configPath)) {
        sendJson(res, 400, notConfigured);
        return;
      }
      let ccConfig: Record<string, unknown>;
      try {
        ccConfig = JSON.parse(fs.readFileSync(configPath, "utf-8")) as Record<string, unknown>;
      } catch {
        sendJson(res, 400, notConfigured);
        return;
      }
      if (!claudeDesktopReadyForApiKeyWrite(ccConfig, port)) {
        sendJson(res, 400, notConfigured);
        return;
      }
      const nextDesktop = patchClaudeDesktopApiKeyOnly(ccConfig, applyApiKey);
      fs.writeFileSync(configPath, `${JSON.stringify(nextDesktop, null, 2)}\n`, "utf-8");
      serverInstance.getConfig().setClaudeDesktopApiKeyId(apiKeyId);
      sendJson(res, 200, { status: "ok", message: `Updated API key in ${configPath}` });
      return;
    }

    if (target === "claudeCode" && body.patchClaudeModelsOnly) {
      const m = body.claudeDefaultModels;
      if (!m || typeof m !== "object") {
        sendJson(res, 400, { status: "error", message: "claudeDefaultModels is required" });
        return;
      }
      const dir = path.dirname(claudePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      let root: Record<string, unknown> = {};
      if (fs.existsSync(claudePath)) {
        try {
          root = JSON.parse(fs.readFileSync(claudePath, "utf-8")) as Record<string, unknown>;
        } catch {
          root = {};
        }
      }
      root.env = applyClaudeDefaultModelsToEnv(
        { ...((root.env as Record<string, unknown>) || {}) },
        m
      );
      fs.writeFileSync(claudePath, `${JSON.stringify(root, null, 2)}\n`, "utf-8");
      sendJson(res, 200, {
        status: "ok",
        message: `Updated Claude default model env in ${claudePath}`,
      });
      return;
    }

    if (target === "codex" && body.patchCodexModelOnly) {
      const m = typeof body.model === "string" ? body.model.trim() : "";
      if (!fs.existsSync(codexPath)) {
        sendJson(res, 400, {
          status: "error",
          message: "Codex config file does not exist yet. Apply the template first.",
        });
        return;
      }
      const raw = fs.readFileSync(codexPath, "utf-8");
      const nextModel = m || CODEX_DEFAULT_MODEL;
      // A missing top-level model must be inserted, never replace a profile's model.
      const section = raw.search(/^\s*\[/m);
      const top = section < 0 ? raw : raw.slice(0, section);
      const modelLine = `model = ${JSON.stringify(nextModel)}`;
      const key = /^[ \t]*model\s*=.*$/m;
      let updated = key.test(top)
        ? top.replace(key, () => modelLine) + raw.slice(top.length)
        : `${modelLine}\n${raw}`;
      await writeCatalogForCurrentProvider(
        nextModel,
        codexVisionFromBody(body.codexVision),
        codexExcludeFromBody(body.codexExclude),
        codexPrimaryModelFromBody(body.codexPrimaryModel)
      );
      updated = ensureCodexModelCatalogJsonField(updated);
      fs.writeFileSync(codexPath, updated, "utf-8");
      sendJson(res, 200, { status: "ok", message: `Updated model in ${codexPath}` });
      return;
    }

    const applyApiKey = resolveApplyApiKey();
    if (apiKeys.enabled && applyApiKey === undefined) {
      return;
    }

    if (target === "claudeCode") {
      if (existingClaude.status === "wrong_target" && !overwrite) {
        sendJson(res, 409, {
          status: "error",
          code: "NEEDS_OVERWRITE",
          message:
            "Claude Code settings point to a different base URL. Confirm overwrite to apply CCRelay defaults.",
        });
        return;
      }
      if (existingClaude.status === "invalid" && !overwrite) {
        sendJson(res, 409, {
          status: "error",
          code: "NEEDS_OVERWRITE",
          message: "settings.json is not valid JSON. Overwrite to replace with a fresh template.",
        });
        return;
      }

      const dir = path.dirname(claudePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      let root: Record<string, unknown> = {};
      if (fs.existsSync(claudePath)) {
        try {
          root = JSON.parse(fs.readFileSync(claudePath, "utf-8")) as Record<string, unknown>;
        } catch {
          root = {};
        }
      }
      const oldEnv = (root.env as Record<string, unknown>) || {};
      const merged = {
        ...oldEnv,
        ...buildClaudeDefaultEnv(port, applyApiKey ?? CCRELAY_CLIENT_KEY_PLACEHOLDER),
      };
      root.env = merged;
      fs.writeFileSync(claudePath, `${JSON.stringify(root, null, 2)}\n`, "utf-8");
      sendJson(res, 200, { status: "ok", message: `Updated ${claudePath}` });
      return;
    }

    if (target === "codex") {
      if (existingCodex.status === "wrong_target" && !overwrite) {
        sendJson(res, 409, {
          status: "error",
          code: "NEEDS_OVERWRITE",
          message:
            "Codex config points elsewhere. Confirm overwrite to point model_provider at CCRelay.",
        });
        return;
      }
      const dir = path.dirname(codexPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const codexModel =
        typeof body.model === "string" && body.model.trim()
          ? body.model.trim()
          : CODEX_DEFAULT_MODEL;
      await writeCatalogForCurrentProvider(
        codexModel,
        codexVisionFromBody(body.codexVision),
        codexExcludeFromBody(body.codexExclude),
        codexPrimaryModelFromBody(body.codexPrimaryModel)
      );
      const existing = fs.existsSync(codexPath) ? fs.readFileSync(codexPath, "utf-8") : "";
      fs.writeFileSync(
        codexPath,
        patchCodexConfigContent(existing, port, codexModel, applyApiKey),
        "utf-8"
      );
      sendJson(res, 200, { status: "ok", message: `Updated ${codexPath}` });
      return;
    }

    if (target === "claudeDesktop") {
      const dir = claudeDesktopDir();
      if (!dir) {
        sendJson(res, 400, {
          status: "error",
          message: "Claude Desktop configuration is not supported on this platform.",
        });
        return;
      }
      const existing = detectClaudeDesktop(dir, port, apiKeyCtx);
      if (
        existing &&
        (existing.status === "wrong_target" || existing.status === "invalid") &&
        !overwrite
      ) {
        sendJson(res, 409, {
          status: "error",
          code: "NEEDS_OVERWRITE",
          message:
            existing.status === "invalid"
              ? "Claude Desktop config file is not valid JSON. Confirm overwrite."
              : "Claude Desktop config points to a different base URL. Confirm overwrite.",
        });
        return;
      }

      const configLibDir = path.join(dir, "configLibrary");
      if (!fs.existsSync(configLibDir)) {
        fs.mkdirSync(configLibDir, { recursive: true });
      }

      // 1. developer_settings.json — merge
      const devSettingsPath = path.join(dir, "developer_settings.json");
      let devSettings: Record<string, unknown> = {};
      if (fs.existsSync(devSettingsPath)) {
        try {
          devSettings = JSON.parse(fs.readFileSync(devSettingsPath, "utf-8")) as Record<
            string,
            unknown
          >;
        } catch {
          devSettings = {};
        }
      }
      devSettings.allowDevTools = true;
      fs.writeFileSync(devSettingsPath, `${JSON.stringify(devSettings, null, 2)}\n`, "utf-8");

      // 2. claude_desktop_config.json — merge
      const desktopConfigPath = path.join(dir, "claude_desktop_config.json");
      let desktopConfig: Record<string, unknown> = {};
      if (fs.existsSync(desktopConfigPath)) {
        try {
          desktopConfig = JSON.parse(fs.readFileSync(desktopConfigPath, "utf-8")) as Record<
            string,
            unknown
          >;
        } catch {
          desktopConfig = {};
        }
      }
      desktopConfig.deploymentMode = "3p";
      fs.writeFileSync(desktopConfigPath, `${JSON.stringify(desktopConfig, null, 2)}\n`, "utf-8");

      // 3. configLibrary/_meta.json — reuse existing appliedId or generate new one
      const metaPath = path.join(configLibDir, "_meta.json");
      const existingMeta = readClaudeDesktopMeta(dir);
      const appliedId = existingMeta?.appliedId ?? crypto.randomUUID();
      const meta = {
        appliedId,
        entries: [
          {
            id: appliedId,
            name: "CCRelay",
          },
        ],
      };
      fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, "utf-8");

      // 4. configLibrary/{appliedId}.json — merge
      const configPath = path.join(configLibDir, `${appliedId}.json`);
      let ccConfig: Record<string, unknown> = {};
      if (fs.existsSync(configPath)) {
        try {
          ccConfig = JSON.parse(fs.readFileSync(configPath, "utf-8")) as Record<string, unknown>;
        } catch {
          ccConfig = {};
        }
      }
      ccConfig.coworkEgressAllowedHosts = ["*"];
      ccConfig.disableDeploymentModeChooser = true;
      ccConfig.inferenceProvider = "gateway";
      ccConfig.inferenceGatewayBaseUrl = `http://127.0.0.1:${port}/anthropic`;
      ccConfig.inferenceGatewayApiKey = applyApiKey ?? "1";
      const existingHeaders = readClaudeDesktopCustomHeaders(ccConfig) ?? {};
      ccConfig.inferenceCustomHeaders = {
        ...existingHeaders,
        ...expectedClaudeDesktopCustomHeaders(),
      };
      delete ccConfig.inferenceGatewayHeaders;
      ccConfig.disableEssentialTelemetry = true;
      ccConfig.disableNonessentialTelemetry = true;
      fs.writeFileSync(configPath, `${JSON.stringify(ccConfig, null, 2)}\n`, "utf-8");
      const writtenKeyId = typeof body.apiKeyId === "string" ? body.apiKeyId.trim() : "";
      serverInstance
        .getConfig()
        .setClaudeDesktopApiKeyId(apiKeys.enabled && writtenKeyId ? writtenKeyId : undefined);

      sendJson(res, 200, { status: "ok", message: `Updated Claude Desktop config in ${dir}` });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    sendJson(res, 500, { status: "error", message });
  }
}
