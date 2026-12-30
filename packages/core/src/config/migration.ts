import semver from "semver";
import type { BlockPattern, BlockRule, ForwardRule, RoutingConfigInput } from "../types";
import {
  CONFIG_VERSION,
  DEFAULT_CONCURRENCY_REQUEST_TIMEOUT,
  getDefaultConfig,
  LEGACY_CONCURRENCY_REQUEST_TIMEOUT,
} from "./defaults";
import { mergeBlockRuleLists, mergeForwardRuleLists } from "./merge";

const CONFIG_UPGRADE_TARGET = CONFIG_VERSION;

/** True when the on-disk config should be upgraded to {@link CONFIG_VERSION}. */
export function needsConfigUpgrade(fileVersion: string | null): boolean {
  if (!fileVersion) {
    return true;
  }
  const coerced = semver.coerce(fileVersion);
  return !coerced || semver.lt(coerced, CONFIG_UPGRADE_TARGET);
}

/**
 * If `concurrency.requestTimeout` is still the legacy default (60), set it to 0 (unlimited).
 * Mutates `rawFile` in place. Returns whether the timeout field changed.
 */
export function applyConcurrencyRequestTimeoutMigration(rawFile: Record<string, unknown>): boolean {
  const concurrency = rawFile.concurrency;
  if (!concurrency || typeof concurrency !== "object" || Array.isArray(concurrency)) {
    return false;
  }
  const c = concurrency as Record<string, unknown>;
  if (c.requestTimeout === LEGACY_CONCURRENCY_REQUEST_TIMEOUT) {
    c.requestTimeout = DEFAULT_CONCURRENCY_REQUEST_TIMEOUT;
    return true;
  }
  return false;
}

const STOCK_OFFICIAL_NAME = "Claude Official";
const STOCK_OFFICIAL_BASE_URL = "https://api.anthropic.com";
const STOCK_OFFICIAL_KEYS = new Set([
  "name",
  "baseUrl",
  "base_url",
  "mode",
  "providerType",
  "provider_type",
  "enabled",
  "headers",
]);

function readProviderString(
  provider: Record<string, unknown>,
  camel: string,
  snake: string
): string {
  const camelValue = provider[camel];
  if (typeof camelValue === "string") {
    return camelValue;
  }
  const snakeValue = provider[snake];
  return typeof snakeValue === "string" ? snakeValue : "";
}

function isEmptyHeaders(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  return Object.keys(value).length === 0;
}

/** True when `official` is still the factory passthrough entry with no user edits. */
export function isStockOfficialProvider(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return false;
  }
  const provider = raw as Record<string, unknown>;
  for (const key of Object.keys(provider)) {
    if (!STOCK_OFFICIAL_KEYS.has(key)) {
      return false;
    }
  }
  if (provider.name !== STOCK_OFFICIAL_NAME) {
    return false;
  }
  if (readProviderString(provider, "baseUrl", "base_url") !== STOCK_OFFICIAL_BASE_URL) {
    return false;
  }
  const mode = typeof provider.mode === "string" ? provider.mode : "passthrough";
  if (mode !== "passthrough") {
    return false;
  }
  const providerType = readProviderString(provider, "providerType", "provider_type") || "anthropic";
  if (providerType !== "anthropic") {
    return false;
  }
  if (provider.enabled === false) {
    return false;
  }
  return isEmptyHeaders(provider.headers);
}

function remainingProviderIds(providers: Record<string, unknown>): string[] {
  return Object.keys(providers);
}

function nextDefaultProviderId(
  providers: Record<string, unknown>,
  currentProvider: string | undefined
): string {
  if (currentProvider && currentProvider in providers) {
    return currentProvider;
  }
  return remainingProviderIds(providers)[0] ?? "";
}

/**
 * Delete unused factory `official` and retarget `defaultProvider` when needed.
 * Mutates `rawFile` in place. Returns whether `official` was removed.
 */
export function removeUnusedStockOfficial(
  rawFile: Record<string, unknown>,
  currentProvider: string | undefined
): boolean {
  if (!currentProvider || currentProvider === "official") {
    return false;
  }
  const providersRaw = rawFile.providers;
  if (!providersRaw || typeof providersRaw !== "object" || Array.isArray(providersRaw)) {
    return false;
  }
  const providers = providersRaw as Record<string, unknown>;
  if (!isStockOfficialProvider(providers.official)) {
    return false;
  }

  delete providers.official;

  const defaultProvider = rawFile.defaultProvider ?? rawFile.default_provider;
  if (defaultProvider === "official") {
    const next = nextDefaultProviderId(providers, currentProvider);
    if (next) {
      rawFile.defaultProvider = next;
    } else {
      delete rawFile.defaultProvider;
    }
    delete rawFile.default_provider;
  }
  return true;
}

/**
 * Bump `configVersion` to {@link CONFIG_VERSION} and migrate legacy concurrency timeout when applicable.
 * Also drops an unused factory `official` provider.
 */
export function prepareConfigUpgrade025(
  rawFile: Record<string, unknown>,
  fileVersion: string | null,
  currentProvider?: string
): { changed: boolean; concurrencyTimeoutMigrated: boolean; stockOfficialRemoved: boolean } {
  if (!needsConfigUpgrade(fileVersion)) {
    return { changed: false, concurrencyTimeoutMigrated: false, stockOfficialRemoved: false };
  }
  const concurrencyTimeoutMigrated = applyConcurrencyRequestTimeoutMigration(rawFile);
  const stockOfficialRemoved = removeUnusedStockOfficial(rawFile, currentProvider);
  rawFile.configVersion = CONFIG_VERSION;
  return { changed: true, concurrencyTimeoutMigrated, stockOfficialRemoved };
}

/**
 * Legacy config (no `configVersion` in YAML): derive unified forward/block rules from
 * `proxy` / legacy `block` / `openaiBlock` / `passthrough`, then merge with bundled defaults.
 */
export function computeLegacyMigratedRouting(rawRouting: RoutingConfigInput | undefined): {
  forward: ForwardRule[];
  block: BlockRule[];
} {
  const rawRoutingSafe = rawRouting ?? {};
  const proxy: string[] = rawRoutingSafe.proxy ?? [
    "/v1/messages",
    "/v1/chat/completions",
    "/v1/models",
    "/v1/responses",
  ];
  let forwardRules = [...proxy.map((p: string) => ({ path: p, provider: "auto" }))];
  const legacyBlock: BlockPattern[] = (rawRoutingSafe.block || []).map(
    (b: { path: string; response?: string; code?: number }): BlockPattern => ({
      path: b.path,
      response: b.response || "",
      code: b.code ?? 200,
    })
  );
  const legacyOpenaiBlock: BlockPattern[] = (rawRoutingSafe.openaiBlock || []).map(
    (b: { path: string; response?: string; code?: number }): BlockPattern => ({
      path: b.path,
      response: b.response || "",
      code: b.code ?? 200,
    })
  );
  const defaultPassthroughGuard = ["/v1/users/*", "/v1/organizations/*"];
  const passthroughRaw = rawRoutingSafe.passthrough;
  let passthroughPaths: string[] = Array.isArray(passthroughRaw)
    ? passthroughRaw.filter((x): x is string => typeof x === "string")
    : defaultPassthroughGuard;
  if (passthroughPaths.length === 0) {
    passthroughPaths = defaultPassthroughGuard;
  }
  const legacyPassthroughGuard: BlockRule[] = passthroughPaths.map((globPath: string) => ({
    path: globPath,
    condition: { providerNot: ["official"] },
    response: "",
    code: 200,
  }));

  const blockRules: BlockRule[] = [
    ...legacyBlock.map((b: BlockPattern) => ({
      path: b.path,
      response: b.response,
      code: b.code ?? 200,
    })),
    ...legacyOpenaiBlock.map((b: BlockPattern) => ({
      path: b.path,
      response: b.response,
      code: b.code ?? 200,
    })),
    ...legacyPassthroughGuard,
    {
      path: "/anthropic/v1/users/*",
      condition: { providerNot: ["official"] },
      response: "",
      code: 200,
    },
    {
      path: "/anthropic/v1/organizations/*",
      condition: { providerNot: ["official"] },
      response: "",
      code: 200,
    },
  ];

  const defRt = getDefaultConfig().routing;
  forwardRules = mergeForwardRuleLists(defRt?.forward ?? [], forwardRules);
  const mergedBlockRules = mergeBlockRuleLists(defRt?.block ?? [], blockRules);

  return { forward: forwardRules, block: mergedBlockRules };
}
