/**
 * Configuration management for CCRelay
 * Reads configuration from ~/.ccrelay/config.yaml
 * Auto-initializes config file with defaults if not exists
 */

import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "js-yaml";
import { atomicWrite } from "./atomicFile";
import { moveProviderProfiles } from "./modelProfiles";
import {
  ProviderConfigSchema,
  FileConfigSchema,
  type FileConfigInput,
  type ProviderConfigInput,
  type RouterConfig,
  type RoutingConfigInput,
  type Provider,
  type ForwardRule,
  type BlockRule,
  type ConcurrencyConfig,
  type RouteQueueConfig,
  type DatabaseConfig,
  type WebSearchGlobalConfig,
  type ApiKeyRecord,
  type ApiKeysConfig,
} from "../types";
import type { LogRetentionPolicy } from "../database/types";
import {
  CONFIG_VERSION,
  DEFAULT_CONFIG_YAML,
  DEFAULT_UPSTREAM_TIMEOUT_SECONDS,
  getDefaultConfig,
} from "./defaults";
import { expandEnvVarsInObject } from "./env";
import { deepMerge, mergeFileConfigWithDefaults, mergeRoutingInputs, omitNullDeep } from "./merge";
import { parseProvider, sortProviderMapKeys, resolveProviderKeyInMap } from "./provider-utils";
import { ConfigState, STATE_FILENAME } from "./state";
import {
  applyConcurrencyRequestTimeoutMigration,
  computeLegacyMigratedRouting,
  needsConfigUpgrade,
  prepareConfigUpgrade025,
  removeUnusedStockOfficial,
} from "./migration";
import { buildRoutingFromMerged } from "./builders/routing";
import {
  buildConcurrencyConfig,
  buildRouteQueues,
  resolveUpstreamTimeoutSeconds,
} from "./builders/concurrency";
import { buildDatabaseConfig } from "./builders/database";
import { buildWebSearchConfig } from "./builders/web-search";
import { buildSmartRoutingConfig } from "./builders/smart-routing";
import { buildClientVersionDetectionConfig } from "./builders/client-version-detection";
import { API_KEY_PREFIX, buildApiKeysConfig, DEFAULT_API_KEYS_CONFIG } from "./builders/api-keys";
import { resolveLoggingStoreBodies, resolveLogRetention, resolveLogMaxBodyBytes } from "./logging";

export { getDefaultRoutingSettings } from "./defaults";
export { resolveLoggingStoreBodies, DEFAULT_LOGGING_STORE_BODIES } from "./logging";
export { expandEnvVarsInObject } from "./env";
export { mergeFileConfigWithDefaults } from "./merge";
export {
  sortProviderMapKeys,
  providerIdFuzzyBaseForDuplicateKey,
  isDuplicateStyleProviderId,
  resolveProviderKeyInMap,
} from "./provider-utils";
export { buildWebSearchConfig } from "./builders/web-search";
export { buildApiKeysConfig, maskApiKeyValue, API_KEY_PREFIX } from "./builders/api-keys";

function expandPath(filepath: string): string {
  if (filepath.startsWith("~")) {
    return path.join(os.homedir(), filepath.slice(1));
  }
  return filepath;
}

function generateApiBearerToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function generateApiKeyId(): string {
  return `key_${crypto.randomBytes(4).toString("hex")}`;
}

function generateApiKeySecret(): string {
  return `${API_KEY_PREFIX}${crypto.randomBytes(24).toString("base64url")}`;
}

function readApiKeysSection(raw: Record<string, unknown>): Record<string, unknown> {
  const section = raw.apiKeys;
  if (section && typeof section === "object" && !Array.isArray(section)) {
    return { ...(section as Record<string, unknown>) };
  }
  return { enabled: false, keys: [] };
}

function readApiKeysList(section: Record<string, unknown>): Record<string, unknown>[] {
  if (!Array.isArray(section.keys)) {
    return [];
  }
  return section.keys.filter(
    (entry): entry is Record<string, unknown> =>
      !!entry && typeof entry === "object" && !Array.isArray(entry)
  );
}

function rewriteApiKeyProviderIds(
  rawConfig: Record<string, unknown>,
  rewrite: (providerId: string) => string | null
): void {
  const section = rawConfig.apiKeys;
  if (!section || typeof section !== "object" || Array.isArray(section)) {
    return;
  }
  const apiKeys = section as Record<string, unknown>;
  if (!Array.isArray(apiKeys.keys)) {
    return;
  }
  for (const entry of apiKeys.keys) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      continue;
    }
    const rec = entry as Record<string, unknown>;
    if (rec.allowAllProviders === true || rec.allow_all_providers === true) {
      continue;
    }
    if (!Array.isArray(rec.providers)) {
      continue;
    }
    const next: string[] = [];
    const seen = new Set<string>();
    for (const id of rec.providers) {
      if (typeof id !== "string") {
        continue;
      }
      const rewritten = rewrite(id);
      if (!rewritten || seen.has(rewritten)) {
        continue;
      }
      seen.add(rewritten);
      next.push(rewritten);
    }
    rec.providers = next;
  }
}

function dumpConfigYaml(raw: Record<string, unknown>): string {
  return yaml.dump(raw, {
    indent: 2,
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
    forceQuotes: false,
  });
}

function validationIssue(raw: unknown): string | undefined {
  const parsed = FileConfigSchema.safeParse(expandEnvVarsInObject(raw));
  if (parsed.success) {
    return undefined;
  }
  const issue = parsed.error.issues[0];
  return `${issue.path.join(".")}: ${issue.message}`;
}

function mergeProviderEdit(
  existing: ProviderConfigInput | undefined,
  edit: ProviderConfigInput
): ProviderConfigInput {
  const next: Record<string, unknown> = { ...existing };
  for (const [key, value] of Object.entries(edit)) {
    if (value === undefined) {
      continue;
    }
    const snake = key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
    if (snake !== key) {
      delete next[snake];
    }
    if (key === "platformRule" && value === "auto") {
      delete next.platformRule;
      delete next.openaiCompat;
      delete next.openai_compat;
    } else {
      next[key] = value;
    }
  }
  return next as ProviderConfigInput;
}

export class ConfigManager {
  private config: RouterConfig;
  private configPath: string;
  private readonly configState: ConfigState;
  private configChangeCallbacks: Set<() => void> = new Set();

  private fileWatcher: fs.FSWatcher | null = null;
  private fileWatchDebounce: NodeJS.Timeout | null = null;
  private saving = false;
  private lastConfigError?: string;
  get configError(): string | undefined {
    return this.lastConfigError;
  }

  constructor() {
    this.configPath = expandPath(path.join(os.homedir(), ".ccrelay", "config.yaml"));
    this.configState = new ConfigState(path.join(os.homedir(), ".ccrelay", STATE_FILENAME));

    // Do not backfill, migrate or write a generated token into a broken file on startup.
    if (fs.existsSync(this.configPath)) {
      try {
        this.lastConfigError = validationIssue(yaml.load(fs.readFileSync(this.configPath, "utf8")));
      } catch {
        this.lastConfigError = "Invalid YAML";
      }
    }
    if (!this.lastConfigError) {
      this.ensureConfigFile();
    }
    this.config = this.loadConfig(!this.lastConfigError);

    this.startFileWatcher();
  }

  private startFileWatcher(): void {
    this.stopFileWatcher();

    if (!fs.existsSync(this.configPath)) {
      return;
    }

    try {
      this.fileWatcher = fs.watch(path.dirname(this.configPath), (_event, filename) => {
        if (filename && filename !== path.basename(this.configPath)) {
          return;
        }
        if (this.saving) {
          return;
        }
        if (this.fileWatchDebounce) {
          clearTimeout(this.fileWatchDebounce);
        }
        this.fileWatchDebounce = setTimeout(() => {
          this.fileWatchDebounce = null;
          console.log("[ConfigManager] Config file changed externally, reloading...");
          this.reload();
        }, 300);
      });
    } catch {
      // fs.watch may fail on some platforms; non-critical
    }
  }

  private stopFileWatcher(): void {
    if (this.fileWatchDebounce) {
      clearTimeout(this.fileWatchDebounce);
      this.fileWatchDebounce = null;
    }
    if (this.fileWatcher) {
      this.fileWatcher.close();
      this.fileWatcher = null;
    }
  }

  private writeConfigYamlToDisk(raw: Record<string, unknown>): void {
    this.saving = true;
    try {
      atomicWrite(this.configPath, dumpConfigYaml(raw));
    } finally {
      this.saving = false;
    }
  }

  private writeServerBearerToDisk(token: string): void {
    try {
      const raw = fs.existsSync(this.configPath)
        ? ((yaml.load(fs.readFileSync(this.configPath, "utf-8")) as Record<string, unknown>) ?? {})
        : {};
      const prevServer =
        raw.server && typeof raw.server === "object" && !Array.isArray(raw.server)
          ? { ...(raw.server as Record<string, unknown>) }
          : {};
      prevServer.apiBearerToken = token;
      raw.server = prevServer;

      const yamlContent = yaml.dump(raw, {
        indent: 2,
        lineWidth: -1,
        noRefs: true,
        quotingType: '"',
        forceQuotes: false,
      });
      this.saving = true;
      atomicWrite(this.configPath, yamlContent);
      this.saving = false;
      console.warn("[ConfigManager] Wrote server.apiBearerToken after missing merge result");
    } catch (err) {
      this.saving = false;
      console.error("[ConfigManager] writeServerBearerToDisk failed:", err);
    }
  }

  private ensureBearerTokenPersisted(): void {
    if (!fs.existsSync(this.configPath)) {
      return;
    }
    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const raw = yaml.load(content) as Record<string, unknown> | null;
      if (!raw || typeof raw !== "object") {
        return;
      }

      let serverRaw = raw.server;
      let serverObj: Record<string, unknown>;
      if (serverRaw && typeof serverRaw === "object" && !Array.isArray(serverRaw)) {
        serverObj = { ...(serverRaw as Record<string, unknown>) };
      } else {
        serverObj = {};
        raw.server = serverObj;
      }

      const existing =
        typeof serverObj.apiBearerToken === "string" ? serverObj.apiBearerToken.trim() : "";
      if (existing.length > 0) {
        return;
      }

      serverObj.apiBearerToken = generateApiBearerToken();
      raw.server = serverObj;

      const yamlContent = yaml.dump(raw, {
        indent: 2,
        lineWidth: -1,
        noRefs: true,
        quotingType: '"',
        forceQuotes: false,
      });
      this.saving = true;
      atomicWrite(this.configPath, yamlContent);
      this.saving = false;
      console.log("[ConfigManager] Generated server.apiBearerToken and persisted to config.yaml");
    } catch (err) {
      this.saving = false;
      console.error("[ConfigManager] ensureBearerTokenPersisted failed:", err);
    }
  }

  private ensureConfigFile(): void {
    const configDir = path.dirname(this.configPath);

    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true });
    }

    if (!fs.existsSync(this.configPath)) {
      console.log(`[ConfigManager] Creating default config at ${this.configPath}`);
      atomicWrite(this.configPath, DEFAULT_CONFIG_YAML, null);
      return;
    }

    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const existingConfig = yaml.load(content) as Record<string, unknown> | null;

      if (!existingConfig || typeof existingConfig !== "object") {
        return;
      }

      const defaults = yaml.load(DEFAULT_CONFIG_YAML) as Record<string, unknown>;
      let changed = false;

      for (const key of Object.keys(defaults)) {
        if (!(key in existingConfig)) {
          existingConfig[key] = defaults[key];
          changed = true;
        } else if (
          typeof defaults[key] === "object" &&
          defaults[key] !== null &&
          !Array.isArray(defaults[key]) &&
          typeof existingConfig[key] === "object" &&
          existingConfig[key] !== null &&
          !Array.isArray(existingConfig[key])
        ) {
          const defObj = defaults[key] as Record<string, unknown>;
          const existObj = existingConfig[key] as Record<string, unknown>;
          if (key === "logging" && !("storeBodies" in existObj)) {
            // Resolve legacy flags BEFORE backfilling the bundled true default.
            existObj.storeBodies = resolveLoggingStoreBodies(existObj);
            changed = true;
          }
          for (const subKey of Object.keys(defObj)) {
            if (!(subKey in existObj)) {
              existObj[subKey] = defObj[subKey];
              changed = true;
            }
          }
        }
      }

      if (changed) {
        console.log(`[ConfigManager] Back-filled missing fields in ${this.configPath}`);
        const yamlContent = yaml.dump(existingConfig, {
          indent: 2,
          lineWidth: -1,
          noRefs: true,
          quotingType: '"',
          forceQuotes: false,
        });
        this.saving = true;
        atomicWrite(this.configPath, yamlContent);
        this.saving = false;
      }
    } catch (err) {
      console.error(`[ConfigManager] Error reading config file:`, err);
    }
  }

  private loadConfig(allowWrites = true): RouterConfig {
    console.log(`[ConfigManager] Loading config from ${this.configPath}`);

    if (allowWrites) {
      this.ensureBearerTokenPersisted();
    }

    let fileConfig: FileConfigInput = {};
    let rawApiKeysFromDisk: unknown;
    let fileParseSucceeded = false;
    try {
      if (fs.existsSync(this.configPath)) {
        const content = fs.readFileSync(this.configPath, "utf-8");
        const rawConfig = yaml.load(content);
        if (rawConfig && typeof rawConfig === "object") {
          const expanded = expandEnvVarsInObject(rawConfig) as Record<string, unknown>;
          rawApiKeysFromDisk = expanded.apiKeys;
          const result = FileConfigSchema.safeParse(expanded);
          if (result.success) {
            fileConfig = result.data;
            fileParseSucceeded = true;
          } else {
            console.warn("[ConfigManager] Config validation failed:", result.error.format());
          }
        }
      }
    } catch (err) {
      console.error(`[ConfigManager] Failed to load config:`, err);
    }

    const defaults = getDefaultConfig();
    const merged = mergeFileConfigWithDefaults(defaults, fileConfig);

    const providers: Record<string, Provider> = {};
    if (merged.providers) {
      for (const [id, config] of Object.entries(merged.providers)) {
        const result = ProviderConfigSchema.safeParse(config);
        if (result.success) {
          providers[id] = parseProvider(id, result.data);
        } else {
          console.warn(`[ConfigManager] Provider ${id} validation failed:`, result.error.format());
        }
      }
    }

    const database = buildDatabaseConfig(merged.logging);

    const rawFileObj = ((): Record<string, unknown> => {
      try {
        const raw = fs.readFileSync(this.configPath, "utf-8");
        return (yaml.load(raw) as Record<string, unknown>) ?? {};
      } catch {
        return {};
      }
    })();
    const fileConfigVersion =
      typeof rawFileObj.configVersion === "string" ? rawFileObj.configVersion : null;
    const needsLegacyRoutingMigration = !fileConfigVersion;
    const persistedCurrentProvider = this.configState.readCurrentProviderId();
    let stockOfficialRemoved = false;

    const rawRouting = merged.routing ?? {};
    let forwardRules: ForwardRule[];
    let blockRules: BlockRule[];

    if (!allowWrites || !fileParseSucceeded || !needsLegacyRoutingMigration) {
      const r = buildRoutingFromMerged(rawRouting);
      forwardRules = r.forward;
      blockRules = r.block;
    } else {
      const migrated = computeLegacyMigratedRouting(rawRouting);
      forwardRules = migrated.forward;
      blockRules = migrated.block;

      try {
        merged.configVersion = CONFIG_VERSION;
        merged.routing = { forward: forwardRules, block: blockRules };
        const writeTarget = { ...rawFileObj, ...merged };
        if (writeTarget.routing && typeof writeTarget.routing === "object") {
          const rt = writeTarget.routing as Record<string, unknown>;
          delete rt.proxy;
          delete rt.passthrough;
          delete rt.openaiBlock;
        }
        const concurrencyTimeoutMigrated = applyConcurrencyRequestTimeoutMigration(writeTarget);
        if (concurrencyTimeoutMigrated && merged.concurrency) {
          merged.concurrency.requestTimeout = 0;
        }
        stockOfficialRemoved = removeUnusedStockOfficial(writeTarget, persistedCurrentProvider);
        if (stockOfficialRemoved) {
          if (typeof writeTarget.defaultProvider === "string") {
            merged.defaultProvider = writeTarget.defaultProvider;
          } else {
            delete merged.defaultProvider;
          }
        }
        this.writeConfigYamlToDisk(writeTarget);
        console.log(`[ConfigManager] Migrated config to version ${CONFIG_VERSION}`);
      } catch (err) {
        console.error("[ConfigManager] Failed to write migrated config:", err);
        stockOfficialRemoved = false;
      }
    }

    if (
      allowWrites &&
      fileParseSucceeded &&
      !needsLegacyRoutingMigration &&
      needsConfigUpgrade(fileConfigVersion)
    ) {
      try {
        const upgrade = prepareConfigUpgrade025(
          rawFileObj,
          fileConfigVersion,
          persistedCurrentProvider
        );
        if (upgrade.changed) {
          if (upgrade.concurrencyTimeoutMigrated && merged.concurrency) {
            merged.concurrency.requestTimeout = 0;
          }
          merged.configVersion = CONFIG_VERSION;
          stockOfficialRemoved = upgrade.stockOfficialRemoved;
          if (stockOfficialRemoved) {
            if (typeof rawFileObj.defaultProvider === "string") {
              merged.defaultProvider = rawFileObj.defaultProvider;
            } else {
              delete merged.defaultProvider;
            }
          }
          this.writeConfigYamlToDisk(rawFileObj);
          console.log(
            `[ConfigManager] Upgraded config to version ${CONFIG_VERSION}` +
              (upgrade.concurrencyTimeoutMigrated ? " (concurrency.requestTimeout 60 → 0)" : "") +
              (stockOfficialRemoved ? " (removed unused factory official)" : "")
          );
        }
      } catch (err) {
        console.error("[ConfigManager] Failed to upgrade config version:", err);
        stockOfficialRemoved = false;
      }
    }

    if (stockOfficialRemoved) {
      delete providers.official;
    }

    const routing = { forward: forwardRules, block: blockRules };
    const concurrency = buildConcurrencyConfig(merged.concurrency);
    const routeQueues = buildRouteQueues(merged.concurrency?.routes);

    let apiBearerTok =
      typeof merged.server?.apiBearerToken === "string" ? merged.server.apiBearerToken.trim() : "";
    if (apiBearerTok.length === 0) {
      apiBearerTok = generateApiBearerToken();
      if (allowWrites && fileParseSucceeded) {
        this.writeServerBearerToDisk(apiBearerTok);
      }
    }

    const rawWebSearch = merged.webSearch ?? merged.web_search;
    const webSearchConfig = buildWebSearchConfig(rawWebSearch);
    const smartRouting = buildSmartRoutingConfig(merged.smartRouting);
    const clientVersionDetection = buildClientVersionDetectionConfig(merged.clientVersionDetection);
    // Prefer disk `apiKeys` when the rest of the file failed schema validation, so
    // `enabled: true` cannot fall back to the default (auth off).
    const apiKeys = buildApiKeysConfig(
      fileParseSucceeded ? (merged.apiKeys ?? rawApiKeysFromDisk) : rawApiKeysFromDisk
    );

    return {
      port: merged.server?.port || 7575,
      host: merged.server?.host || "127.0.0.1",
      autoStart: merged.server?.autoStart ?? true,
      apiBearerToken: apiBearerTok,
      defaultProvider: merged.defaultProvider || "",
      providers,
      routing,
      concurrency,
      routeQueues,
      upstreamTimeout: resolveUpstreamTimeoutSeconds(merged.concurrency),
      logging: {
        storeBodies: resolveLoggingStoreBodies(merged.logging),
        database,
        retention: resolveLogRetention(merged.logging),
        maxBodyBytes: resolveLogMaxBodyBytes(merged.logging),
      },
      locale: merged.server?.locale,
      webSearch: webSearchConfig,
      smartRouting,
      clientVersionDetection,
      experiments: merged.experiments,
      apiKeys,
    };
  }

  onConfigChanged(callback: () => void): void {
    this.configChangeCallbacks.add(callback);
  }

  offConfigChanged(callback: () => void): void {
    this.configChangeCallbacks.delete(callback);
  }

  private notifyConfigChanged(): void {
    for (const callback of this.configChangeCallbacks) {
      try {
        callback();
      } catch {
        // Ignore callback errors
      }
    }
  }

  reload(): void {
    console.log("[ConfigManager] Reloading configuration...");
    try {
      const raw: unknown = yaml.load(fs.readFileSync(this.configPath, "utf8"));
      const problem = validationIssue(raw);
      if (problem) {
        throw new Error(problem);
      }
      this.ensureConfigFile();
      this.config = this.loadConfig();
      this.lastConfigError = undefined;
    } catch (error) {
      this.lastConfigError =
        error instanceof Error && !(error instanceof yaml.YAMLException)
          ? error.message
          : "Invalid YAML";
      console.warn("[ConfigManager] Keeping last valid configuration:", this.lastConfigError);
      return;
    }
    this.notifyConfigChanged();
  }

  get configValue(): RouterConfig {
    return this.config;
  }

  get providers(): Record<string, Provider> {
    return this.config.providers;
  }

  get enabledProviders(): Provider[] {
    return Object.values(this.config.providers).filter(p => p.enabled !== false);
  }

  getProvider(id: string): Provider | undefined {
    return this.config.providers[id];
  }

  get defaultProvider(): string {
    if (this.config.providers[this.config.defaultProvider]?.enabled === true) {
      return this.config.defaultProvider;
    }
    return this.enabledProviders[0]?.id ?? "";
  }

  getApiBearerToken(): string {
    return this.config.apiBearerToken;
  }

  get port(): number {
    return this.config.port;
  }

  get host(): string {
    return this.config.host;
  }

  get autoStart(): boolean {
    return this.config.autoStart;
  }

  get locale(): string | undefined {
    return this.config.locale;
  }

  get routing() {
    return this.config.routing;
  }

  get forwardRules(): ForwardRule[] {
    return this.config.routing.forward;
  }

  get blockRules(): BlockRule[] {
    return this.config.routing.block;
  }

  get concurrencyConfig(): ConcurrencyConfig | undefined {
    return this.config.concurrency;
  }

  get routeQueues(): RouteQueueConfig[] | undefined {
    return this.config.routeQueues;
  }

  /** Upstream idle timeout in milliseconds; 0 = disabled. */
  get upstreamTimeoutMs(): number {
    const seconds = this.config.upstreamTimeout ?? DEFAULT_UPSTREAM_TIMEOUT_SECONDS;
    return Math.round(seconds * 1000);
  }

  get database(): DatabaseConfig | undefined {
    return this.config.logging.database;
  }

  get enableLogStorage(): boolean {
    return this.config.logging.storeBodies;
  }

  get logRetention(): LogRetentionPolicy {
    return this.config.logging.retention ?? resolveLogRetention(undefined);
  }

  get logMaxBodyBytes(): number {
    return this.config.logging.maxBodyBytes ?? resolveLogMaxBodyBytes(undefined);
  }

  get webSearchConfig(): WebSearchGlobalConfig | undefined {
    return this.config.webSearch;
  }

  get apiKeysConfig(): ApiKeysConfig {
    return this.config.apiKeys ?? DEFAULT_API_KEYS_CONFIG;
  }

  getApiKeyById(id: string): ApiKeyRecord | undefined {
    return this.apiKeysConfig.keys.find(k => k.id === id);
  }

  getCurrentProviderId(): string {
    const persisted = this.configState.readCurrentProviderId();
    if (persisted && this.config.providers[persisted]?.enabled === true) {
      return persisted;
    }
    return this.defaultProvider;
  }

  async setCurrentProviderId(id: string): Promise<void> {
    await this.configState.writeCurrentProviderId(id);
  }

  getClaudeDesktopApiKeyId(): string | undefined {
    return this.configState.readClaudeDesktopApiKeyId();
  }

  setClaudeDesktopApiKeyId(id: string | undefined): void {
    this.configState.writeClaudeDesktopApiKeyId(id);
  }

  getConfigPath(): string {
    return this.configPath;
  }

  getConfigDir(): string {
    return path.dirname(this.configPath);
  }

  configExists(): boolean {
    return fs.existsSync(this.configPath);
  }

  addProvider(id: string, config: ProviderConfigInput): boolean {
    try {
      const result = ProviderConfigSchema.safeParse(config);
      if (!result.success) {
        console.error("[ConfigManager] Provider validation failed:", result.error.format());
        return false;
      }

      const content = fs.readFileSync(this.configPath, "utf-8");
      const rawConfig = yaml.load(content) as Record<string, unknown>;

      if (!rawConfig.providers) {
        rawConfig.providers = {};
      }

      const providers = rawConfig.providers as Record<string, ProviderConfigInput>;
      providers[id] = mergeProviderEdit(providers[id], config);
      if (validationIssue(rawConfig)) {
        return false;
      }

      rawConfig.providers = sortProviderMapKeys(providers);

      const yamlContent = yaml.dump(rawConfig, {
        indent: 2,
        lineWidth: -1,
        noRefs: true,
        quotingType: '"',
        forceQuotes: false,
      });
      this.saving = true;
      atomicWrite(this.configPath, yamlContent);
      this.saving = false;

      this.reload();

      return true;
    } catch (err) {
      this.saving = false;
      console.error("[ConfigManager] Failed to add provider:", err);
      return false;
    }
  }

  deleteProvider(id: string): boolean {
    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const rawConfig = yaml.load(content) as Record<string, unknown>;

      const providers = rawConfig.providers as Record<string, unknown> | undefined;
      if (!providers) {
        console.error(`[ConfigManager] Provider "${id}" not found (no providers map)`);
        return false;
      }

      const keys = Object.keys(providers);
      const resolved = resolveProviderKeyInMap(keys, id);
      if (!resolved) {
        console.error(`[ConfigManager] Provider "${id}" not found in config file`);
        return false;
      }

      delete providers[resolved];

      const dfp = rawConfig.defaultProvider;
      if (dfp !== undefined && dfp !== null) {
        const dfpStr = typeof dfp === "string" || typeof dfp === "number" ? String(dfp) : null;
        if (dfpStr) {
          const defKey =
            resolveProviderKeyInMap(keys, dfpStr) ?? (keys.includes(dfpStr) ? dfpStr : null);
          if (defKey === resolved) {
            const remaining = Object.keys(providers);
            rawConfig.defaultProvider = remaining[0] ?? "";
          }
        }
      }

      rawConfig.providers = sortProviderMapKeys(providers);
      rewriteApiKeyProviderIds(rawConfig, id => (id === resolved ? null : id));

      const yamlContent = yaml.dump(rawConfig, {
        indent: 2,
        lineWidth: -1,
        noRefs: true,
      });
      this.saving = true;
      atomicWrite(this.configPath, yamlContent);
      this.saving = false;

      this.reload();

      return true;
    } catch (err) {
      this.saving = false;
      console.error("[ConfigManager] Failed to delete provider:", err);
      return false;
    }
  }

  /**
   * Rename a provider key in config.yaml, preserving all fields (including apiKey).
   * Updates defaultProvider, webSearch provider lists, routing forward rules, and persisted current provider id.
   */
  renameProvider(oldId: string, newId: string, edit?: ProviderConfigInput): boolean {
    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const rawConfig = yaml.load(content) as Record<string, unknown>;

      const providers = rawConfig.providers as Record<string, unknown> | undefined;
      if (!providers) {
        console.error(`[ConfigManager] Provider "${oldId}" not found (no providers map)`);
        return false;
      }

      const keys = Object.keys(providers);
      const resolvedOld = resolveProviderKeyInMap(keys, oldId);
      if (!resolvedOld) {
        console.error(`[ConfigManager] Provider "${oldId}" not found in config file`);
        return false;
      }

      if (resolveProviderKeyInMap(keys, newId) ?? (keys.includes(newId) ? newId : null)) {
        console.error(`[ConfigManager] Provider "${newId}" already exists`);
        return false;
      }

      const providerEntry = providers[resolvedOld];
      delete providers[resolvedOld];
      providers[newId] = edit
        ? mergeProviderEdit(providerEntry as ProviderConfigInput, edit)
        : providerEntry;

      const dfp = rawConfig.defaultProvider;
      if (dfp !== undefined && dfp !== null) {
        const dfpStr = typeof dfp === "string" || typeof dfp === "number" ? String(dfp) : null;
        if (dfpStr) {
          const defKey =
            resolveProviderKeyInMap(keys, dfpStr) ?? (keys.includes(dfpStr) ? dfpStr : null);
          if (defKey === resolvedOld) {
            rawConfig.defaultProvider = newId;
          }
        }
      }

      const updateProviderIdInWebSearch = (ws: unknown): void => {
        if (!ws || typeof ws !== "object" || Array.isArray(ws)) {
          return;
        }
        const wsObj = ws as Record<string, unknown>;
        const list = wsObj.providers;
        if (!Array.isArray(list)) {
          return;
        }
        wsObj.providers = list.map((entry: unknown): unknown =>
          typeof entry === "string" && entry === resolvedOld ? newId : entry
        );
      };

      updateProviderIdInWebSearch(rawConfig.webSearch);
      updateProviderIdInWebSearch(rawConfig.web_search);

      const routing = rawConfig.routing;
      if (routing && typeof routing === "object" && !Array.isArray(routing)) {
        const routingObj = routing as Record<string, unknown>;
        const forward = routingObj.forward;
        if (Array.isArray(forward)) {
          for (const rule of forward) {
            if (rule && typeof rule === "object" && !Array.isArray(rule)) {
              const r = rule as Record<string, unknown>;
              if (r.provider === resolvedOld) {
                r.provider = newId;
              }
            }
          }
        }
      }

      const block = (routing as RoutingConfigInput | undefined)?.block ?? [];
      for (const rule of block) {
        if (!rule.condition) {
          continue;
        }
        for (const field of ["providers", "providerNot"] as const) {
          const list = rule.condition[field];
          if (list) {
            rule.condition[field] = list.map(id => (id === resolvedOld ? newId : id));
          }
        }
      }
      const smart = (rawConfig.smartRouting ??
        rawConfig.smart_routing) as FileConfigInput["smartRouting"];
      if (smart) {
        for (const rule of smart.modelRules ?? []) {
          if (rule.provider === resolvedOld) {
            rule.provider = newId;
          }
        }
        for (const key of ["include", "exclude"] as const) {
          if (smart[key]) {
            smart[key] = smart[key].map(id =>
              id.startsWith(`${resolvedOld}:`) ? newId + id.slice(resolvedOld.length) : id
            );
          }
        }
      }
      rawConfig.providers = sortProviderMapKeys(providers);
      rewriteApiKeyProviderIds(rawConfig, id => (id === resolvedOld ? newId : id));

      const yamlContent = yaml.dump(rawConfig, {
        indent: 2,
        lineWidth: -1,
        noRefs: true,
      });
      if (validationIssue(rawConfig)) {
        return false;
      }
      const undoProfiles = moveProviderProfiles(resolvedOld, newId);
      try {
        atomicWrite(this.configPath, yamlContent, content);
      } catch (err) {
        undoProfiles?.();
        throw err;
      }

      const persistedCurrent = this.configState.readCurrentProviderId();
      const shouldUpdatePersisted =
        persistedCurrent &&
        (resolveProviderKeyInMap(keys, persistedCurrent) === resolvedOld ||
          persistedCurrent === resolvedOld);

      this.reload();

      if (shouldUpdatePersisted) {
        void this.setCurrentProviderId(newId);
      }

      return true;
    } catch (err) {
      this.saving = false;
      console.error("[ConfigManager] Failed to rename provider:", err);
      return false;
    }
  }

  getConfigRawForApi(): Record<string, unknown> {
    const raw = this.getConfigRaw();
    const serverRaw = raw.server as Record<string, unknown> | undefined;
    let serverClone: Record<string, unknown>;

    if (serverRaw && typeof serverRaw === "object" && !Array.isArray(serverRaw)) {
      serverClone = { ...serverRaw };
      if ("apiBearerToken" in serverClone) {
        serverClone.apiBearerToken = "<redacted>";
      }
    } else {
      serverClone = {};
    }

    const rest = { ...raw };
    delete rest.apiKeys;
    return {
      ...rest,
      // Show effective lists, but never round-trip expanded environment values through the UI.
      routing: mergeRoutingInputs(getDefaultConfig().routing, raw.routing as RoutingConfigInput),
      server: serverClone,
    };
  }

  get smartRoutingConfig() {
    return this.config.smartRouting;
  }

  get clientVersionDetectionConfig() {
    return this.config.clientVersionDetection;
  }

  getConfigRaw(): Record<string, unknown> {
    const content = fs.readFileSync(this.configPath, "utf-8");
    const raw = yaml.load(content) as Record<string, unknown>;
    return {
      logging: raw.logging ?? {},
      concurrency: raw.concurrency ?? {},
      server: raw.server ?? {},
      routing: raw.routing ?? {},
      webSearch: raw.webSearch ?? raw.web_search ?? {},
      smartRouting: raw.smartRouting ?? {},
      experiments: raw.experiments ?? {},
      clientVersionDetection: raw.clientVersionDetection ?? {},
    };
  }

  updateProviderCustomModelsList(providerId: string, list: string[]): boolean {
    return this.updateProviderCowork(providerId, { customModelsList: list });
  }

  updateProviderCowork(
    providerId: string,
    patch: { customModelsList: string[]; modelMap?: Array<{ pattern: string; model: string }> }
  ): boolean {
    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const rawConfig = yaml.load(content) as Record<string, unknown>;
      const providers = rawConfig.providers as Record<string, unknown> | undefined;
      if (!providers) {
        return false;
      }
      const keys = Object.keys(providers);
      const resolved = resolveProviderKeyInMap(keys, providerId);
      if (!resolved) {
        return false;
      }
      const providerRaw = providers[resolved];
      if (!providerRaw || typeof providerRaw !== "object" || Array.isArray(providerRaw)) {
        return false;
      }
      const providerObj = { ...(providerRaw as Record<string, unknown>) };
      providerObj.customModelsList = patch.customModelsList;
      providerObj.custom_models_list = patch.customModelsList;
      providerObj.useCustomModelsList = true;
      providerObj.use_custom_models_list = true;
      if (patch.modelMap !== undefined) {
        providerObj.modelMap = patch.modelMap;
        providerObj.model_map = patch.modelMap;
        providerObj.modelMappingEnabled = true;
        providerObj.model_mapping_enabled = true;
      }
      providers[resolved] = providerObj;
      rawConfig.providers = sortProviderMapKeys(providers as Record<string, ProviderConfigInput>);

      const yamlContent = yaml.dump(rawConfig, {
        indent: 2,
        lineWidth: -1,
        noRefs: true,
        quotingType: '"',
        forceQuotes: false,
      });
      this.saving = true;
      atomicWrite(this.configPath, yamlContent);
      this.saving = false;
      this.reload();
      return true;
    } catch (err) {
      this.saving = false;
      console.error("[ConfigManager] Failed to update provider Cowork config:", err);
      return false;
    }
  }

  updateConfigSection(
    section:
      | "logging"
      | "concurrency"
      | "server"
      | "routing"
      | "webSearch"
      | "smartRouting"
      | "experiments"
      | "clientVersionDetection",
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ): { ok: boolean; error?: string } {
    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const rawConfig = yaml.load(content) as Record<string, unknown>;

      const merge = options?.merge !== false;
      let existing = (rawConfig[section] as Record<string, unknown>) ?? {};
      if (section === "routing" && merge) {
        existing = { ...existing, ...mergeRoutingInputs(getDefaultConfig().routing, existing) };
      }
      rawConfig[section] = omitNullDeep(merge ? deepMerge(existing, data) : data);

      if (section === "routing" && ("forward" in data || "block" in data)) {
        (rawConfig.routing as RoutingConfigInput).useExactRules = true;
      }
      const error = validationIssue(rawConfig);
      if (error) {
        return { ok: false, error };
      }
      atomicWrite(this.configPath, dumpConfigYaml(rawConfig), content);
      this.reload();
      if (this.lastConfigError) {
        return { ok: false, error: this.lastConfigError };
      }
      return { ok: true };
    } catch (err) {
      this.saving = false;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[ConfigManager] Failed to update ${section}:`, err);
      return { ok: false, error: msg };
    }
  }

  private writeRawConfig(rawConfig: Record<string, unknown>): void {
    const yamlContent = yaml.dump(rawConfig, {
      indent: 2,
      lineWidth: -1,
      noRefs: true,
      quotingType: '"',
      forceQuotes: false,
    });
    this.saving = true;
    atomicWrite(this.configPath, yamlContent);
    this.saving = false;
    this.reload();
  }

  setApiKeysEnabled(enabled: boolean): { ok: boolean; error?: string } {
    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const rawConfig = yaml.load(content) as Record<string, unknown>;
      const section = readApiKeysSection(rawConfig);
      section.enabled = enabled;
      if (!Array.isArray(section.keys)) {
        section.keys = [];
      }
      rawConfig.apiKeys = section;
      this.writeRawConfig(rawConfig);
      return { ok: true };
    } catch (err) {
      this.saving = false;
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[ConfigManager] Failed to set apiKeys.enabled:", err);
      return { ok: false, error: msg };
    }
  }

  createApiKey(input: {
    name: string;
    allowAllProviders: boolean;
    providers?: string[];
    enabled?: boolean;
  }): { ok: true; record: ApiKeyRecord } | { ok: false; error: string } {
    const name = input.name.trim();
    if (!name) {
      return { ok: false, error: "Name is required" };
    }
    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const rawConfig = yaml.load(content) as Record<string, unknown>;
      const section = readApiKeysSection(rawConfig);
      const keys = readApiKeysList(section);
      if (
        keys.some(
          k => typeof k.name === "string" && k.name.trim().toLowerCase() === name.toLowerCase()
        )
      ) {
        return { ok: false, error: "A key with this name already exists" };
      }
      const allowAllProviders = input.allowAllProviders === true;
      const providers = allowAllProviders
        ? []
        : [...new Set((input.providers ?? []).map(p => p.trim()).filter(Boolean))];
      const record: ApiKeyRecord = {
        id: generateApiKeyId(),
        name,
        key: generateApiKeySecret(),
        enabled: input.enabled !== false,
        allowAllProviders,
        providers,
        createdAt: Date.now(),
      };
      keys.push({ ...record });
      section.keys = keys;
      if (typeof section.enabled !== "boolean") {
        section.enabled = false;
      }
      rawConfig.apiKeys = section;
      this.writeRawConfig(rawConfig);
      return { ok: true, record };
    } catch (err) {
      this.saving = false;
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[ConfigManager] Failed to create API key:", err);
      return { ok: false, error: msg };
    }
  }

  updateApiKey(
    id: string,
    patch: {
      name?: string;
      enabled?: boolean;
      allowAllProviders?: boolean;
      providers?: string[];
    }
  ): { ok: true; record: ApiKeyRecord } | { ok: false; error: string } {
    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const rawConfig = yaml.load(content) as Record<string, unknown>;
      const section = readApiKeysSection(rawConfig);
      const keys = readApiKeysList(section);
      const idx = keys.findIndex(k => k.id === id);
      if (idx < 0) {
        return { ok: false, error: "API key not found" };
      }
      const current = keys[idx];
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name) {
          return { ok: false, error: "Name is required" };
        }
        if (
          keys.some(
            (k, i) =>
              i !== idx &&
              typeof k.name === "string" &&
              k.name.trim().toLowerCase() === name.toLowerCase()
          )
        ) {
          return { ok: false, error: "A key with this name already exists" };
        }
        current.name = name;
      }
      if (patch.enabled !== undefined) {
        current.enabled = patch.enabled;
      }
      if (patch.allowAllProviders !== undefined) {
        current.allowAllProviders = patch.allowAllProviders;
        if (patch.allowAllProviders) {
          current.providers = [];
        }
      }
      if (patch.providers !== undefined && current.allowAllProviders !== true) {
        current.providers = [...new Set(patch.providers.map(p => p.trim()).filter(Boolean))];
      }
      keys[idx] = current;
      section.keys = keys;
      rawConfig.apiKeys = section;
      this.writeRawConfig(rawConfig);
      const record = this.getApiKeyById(id);
      if (!record) {
        return { ok: false, error: "API key not found after update" };
      }
      return { ok: true, record };
    } catch (err) {
      this.saving = false;
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[ConfigManager] Failed to update API key:", err);
      return { ok: false, error: msg };
    }
  }

  deleteApiKey(id: string): { ok: boolean; error?: string } {
    try {
      const content = fs.readFileSync(this.configPath, "utf-8");
      const rawConfig = yaml.load(content) as Record<string, unknown>;
      const section = readApiKeysSection(rawConfig);
      const keys = readApiKeysList(section);
      const next = keys.filter(k => k.id !== id);
      if (next.length === keys.length) {
        return { ok: false, error: "API key not found" };
      }
      section.keys = next;
      rawConfig.apiKeys = section;
      this.writeRawConfig(rawConfig);
      return { ok: true };
    } catch (err) {
      this.saving = false;
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[ConfigManager] Failed to delete API key:", err);
      return { ok: false, error: msg };
    }
  }

  dispose(): void {
    this.stopFileWatcher();
  }
}
