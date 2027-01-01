import type { Provider, SmartRoutingCatalogEntry, SmartRoutingConfig } from "../../types";
import type { ConfigManager } from "../../config";
import { sortProviderMapKeys } from "../../config/provider-utils";
import { parseCustomModelLine } from "../../converter/models-fallback";
import { minimatch } from "../../utils/helpers";
import { ScopedLogger } from "../../utils/logger";
import { getEnabledDatabase } from "../../database";
import { catalogSourcesToAliasUpserts } from "../../database/model-alias-registry";
import { buildPublicModelId, computeCanonicalAliasHash, looksLikeAliasWireId } from "./aliasHash";
import { fetchProviderModels, type FetchProviderModelsError } from "./fetchProviderModels";

const log = new ScopedLogger("ModelCatalog");

export type SmartRoutingProviderErrorCode = FetchProviderModelsError["errorCode"];

export interface SmartRoutingProviderError {
  providerId: string;
  errorCode: SmartRoutingProviderErrorCode;
}

export interface SmartRoutingCatalogStats {
  providerCount: number;
  modelCount: number;
  lastRefreshedAt?: number;
}

interface ProviderModelsCache {
  modelIds: string[];
  fetchedAt: number;
}

export interface ModelCatalogSnapshot {
  entries: SmartRoutingCatalogEntry[];
  aliasIndex: Map<string, SmartRoutingCatalogEntry>;
  publicIdIndex: Map<string, SmartRoutingCatalogEntry>;
}

function sameSource(a: Provider, b: Provider) {
  return (
    a.baseUrl === b.baseUrl &&
    a.providerType === b.providerType &&
    a.mode === b.mode &&
    a.apiKey === b.apiKey &&
    a.authHeader === b.authHeader
  );
}

export class ModelCatalog {
  private entries: SmartRoutingCatalogEntry[] = [];
  private aliasIndex = new Map<string, SmartRoutingCatalogEntry>();
  private publicIdIndex = new Map<string, SmartRoutingCatalogEntry>();
  private upstreamCache = new Map<string, ProviderModelsCache>();
  private providerErrors = new Map<string, SmartRoutingProviderErrorCode>();
  private refreshPromise: Promise<void> | null = null;

  private readonly sources = new Map<string, Provider>();
  constructor(
    private readonly config: ConfigManager,
    private readonly onRebuilt?: () => void
  ) {
    this.config.onConfigChanged(() => {
      // If the configuration changes during a fetch, finish that pass before
      // fetching models for the new source; never publish the old result as new.
      const refresh = () => this.refreshAll();
      void (this.refreshPromise ? this.refreshPromise.then(refresh) : refresh()).catch(error =>
        log.warn(String(error))
      );
    });
    void this.refreshAll().catch(error => log.warn(String(error)));
  }

  get smartRouting(): SmartRoutingConfig {
    return (
      this.config.configValue.smartRouting ?? {
        enabled: false,
        modelsCache: { ttlSeconds: 600, refreshOnStart: true, onUpstreamFail: "stale" },
        aliasPrefix: "claude-",
        catalogProviderPrefix: true,
        bareModelFallback: { mode: "first-match" },
      }
    );
  }

  isEnabled(): boolean {
    return this.smartRouting.enabled === true;
  }

  async ensureReady(): Promise<void> {
    if (this.refreshPromise !== null) {
      return this.refreshPromise;
    }
    if (
      this.entries.length === 0 ||
      this.enabledProvidersInOrder().some(p => !p.useCustomModelsList && this.expired(p))
    ) {
      await this.refreshAll();
    }
  }

  private expired(provider: Provider): boolean {
    const cache = this.upstreamCache.get(provider.id);
    return (
      !cache || Date.now() - cache.fetchedAt >= this.smartRouting.modelsCache.ttlSeconds * 1000
    );
  }

  async refreshAll(force = false): Promise<void> {
    if (this.refreshPromise !== null) {
      if (!force) {
        return this.refreshPromise;
      }
      await this.refreshPromise;
      if (this.refreshPromise !== null) {
        return this.refreshPromise;
      }
    }
    this.refreshPromise = this.doRefreshAll(force).finally(() => {
      this.refreshPromise = null;
    });
    return this.refreshPromise;
  }

  async refreshProvider(providerId: string): Promise<void> {
    const provider = this.config.getProvider(providerId);
    if (!provider || provider.enabled === false) {
      return;
    }
    if (!provider.useCustomModelsList) {
      await this.fetchUpstreamForProvider(provider, true);
    }
    this.rebuildCatalog();
  }

  /**
   * Write the current catalog's alias hashes into the historical registry.
   * No-op until the leader database is open. Does not delete aliases that left the catalog.
   */
  async persistAliasRegistry(): Promise<void> {
    const db = getEnabledDatabase();
    if (!db) {
      return;
    }
    const seenAt = Date.now();
    const rows = catalogSourcesToAliasUpserts(
      this.entries.map(entry => ({
        providerId: entry.providerId,
        aliasHash: entry.aliasHash,
        legacyAlias: entry.legacyAlias,
        upstreamModelId: entry.upstreamModelId,
        protocol: entry.protocol,
        displayName: entry.displayName,
      })),
      seenAt
    );
    if (rows.length === 0) {
      return;
    }
    try {
      await db.upsertModelAliases(rows);
    } catch (err) {
      log.warn(
        `[catalog] failed to persist model aliases: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  /** Entries visible to clients (include/exclude filters applied). */
  getAll(): SmartRoutingCatalogEntry[] {
    return this.applyRoutingFilters([...this.entries]);
  }

  /** Full catalog for settings UI — exclude filter not applied so excluded models stay manageable. */
  getManageableEntries(): SmartRoutingCatalogEntry[] {
    return this.applyIncludeFilter([...this.entries]);
  }

  getStats(): SmartRoutingCatalogStats {
    const entries = this.getAll();
    const providerIds = new Set(entries.map(e => e.providerId));
    let lastRefreshedAt = 0;
    for (const cache of this.upstreamCache.values()) {
      if (cache.fetchedAt > lastRefreshedAt) {
        lastRefreshedAt = cache.fetchedAt;
      }
    }
    for (const entry of this.entries) {
      if (entry.fetchedAt > lastRefreshedAt) {
        lastRefreshedAt = entry.fetchedAt;
      }
    }
    return {
      providerCount: providerIds.size,
      modelCount: entries.length,
      ...(lastRefreshedAt > 0 ? { lastRefreshedAt } : {}),
    };
  }

  getManageableStats(): SmartRoutingCatalogStats {
    const entries = this.getManageableEntries();
    const providerIds = new Set(entries.map(e => e.providerId));
    let lastRefreshedAt = 0;
    for (const cache of this.upstreamCache.values()) {
      if (cache.fetchedAt > lastRefreshedAt) {
        lastRefreshedAt = cache.fetchedAt;
      }
    }
    for (const entry of this.entries) {
      if (entry.fetchedAt > lastRefreshedAt) {
        lastRefreshedAt = entry.fetchedAt;
      }
    }
    return {
      providerCount: providerIds.size,
      modelCount: entries.length,
      ...(lastRefreshedAt > 0 ? { lastRefreshedAt } : {}),
    };
  }

  getProviderErrors(): SmartRoutingProviderError[] {
    return [...this.providerErrors.entries()].map(([providerId, errorCode]) => ({
      providerId,
      errorCode,
    }));
  }

  lookupByPublicId(id: string): SmartRoutingCatalogEntry | null {
    return this.publicIdIndex.get(id) ?? null;
  }

  lookupByAlias(alias: string): SmartRoutingCatalogEntry | null {
    return this.aliasIndex.get(alias) ?? null;
  }

  lookupByBareId(modelId: string): SmartRoutingCatalogEntry | null {
    const providers = this.enabledProvidersInOrder();
    for (const provider of providers) {
      const publicId = buildPublicModelId(provider.id, modelId);
      const hit = this.publicIdIndex.get(publicId);
      if (hit && this.isEntryVisible(hit)) {
        return hit;
      }
    }
    return null;
  }

  resolveModelWireId(model: string): SmartRoutingCatalogEntry | null {
    const trimmed = model.trim();
    if (!trimmed) {
      return null;
    }

    const colon = trimmed.indexOf(":");
    if (colon > 0) {
      const providerId = trimmed.slice(0, colon);
      const upstreamModelId = trimmed.slice(colon + 1);
      if (!upstreamModelId) {
        return null;
      }
      const provider = this.config.getProvider(providerId);
      if (!provider || provider.enabled === false) {
        return null;
      }
      const publicId = buildPublicModelId(providerId, upstreamModelId);
      const entry = this.publicIdIndex.get(publicId);
      if (!entry || !this.isEntryVisible(entry)) {
        return null;
      }
      return entry;
    }

    if (looksLikeAliasWireId(trimmed, this.smartRouting.aliasPrefix)) {
      const entry = this.aliasIndex.get(trimmed);
      if (!entry || !this.isEntryVisible(entry)) {
        return null;
      }
      return entry;
    }

    if (this.smartRouting.bareModelFallback.mode === "first-match") {
      return this.lookupByBareId(trimmed);
    }

    return null;
  }

  /**
   * True when this provider+model is in the catalog and filtered out by include/exclude.
   * Unknown ids (not in the catalog) are not excluded.
   */
  isExcludedTarget(providerId: string, upstreamModelId: string): boolean {
    const entry = this.publicIdIndex.get(buildPublicModelId(providerId, upstreamModelId));
    return !!entry && !this.isEntryVisible(entry);
  }

  /**
   * True when the client wire id names a catalog entry that fails include/exclude.
   * A bare id is excluded only when every provider copy is filtered out.
   */
  isExcludedWireId(model: string): boolean {
    const trimmed = model.trim();
    if (!trimmed) {
      return false;
    }

    const colon = trimmed.indexOf(":");
    if (colon > 0) {
      const providerId = trimmed.slice(0, colon);
      const upstreamModelId = trimmed.slice(colon + 1);
      if (!upstreamModelId) {
        return false;
      }
      return this.isExcludedTarget(providerId, upstreamModelId);
    }

    if (looksLikeAliasWireId(trimmed, this.smartRouting.aliasPrefix)) {
      const entry = this.aliasIndex.get(trimmed);
      return !!entry && !this.isEntryVisible(entry);
    }

    let any = false;
    for (const provider of this.enabledProvidersInOrder()) {
      const hit = this.publicIdIndex.get(buildPublicModelId(provider.id, trimmed));
      if (!hit) {
        continue;
      }
      any = true;
      if (this.isEntryVisible(hit)) {
        return false;
      }
    }
    return any;
  }

  private async doRefreshAll(force: boolean): Promise<void> {
    const providers = this.enabledProvidersInOrder();
    for (const [id, source] of this.sources) {
      const next = this.config.providers[id];
      if (
        !next ||
        !this.isAggregatableProvider(next) ||
        next.useCustomModelsList ||
        !sameSource(source, next)
      ) {
        this.sources.delete(id);
        this.upstreamCache.delete(id);
        this.providerErrors.delete(id);
      }
    }
    await Promise.all(
      providers.map(async provider => {
        if (!provider.useCustomModelsList && (force || this.expired(provider))) {
          await this.fetchUpstreamForProvider(provider, true);
        }
      })
    );

    this.rebuildCatalog();
    log.info(`[catalog] rebuilt ${this.entries.length} entries`);
  }

  private async fetchUpstreamForProvider(provider: Provider, force: boolean): Promise<void> {
    const cached = this.upstreamCache.get(provider.id);
    const now = Date.now();
    const ttlMs = this.smartRouting.modelsCache.ttlSeconds * 1000;
    if (!force && cached && now - cached.fetchedAt < ttlMs) {
      return;
    }

    const result = await fetchProviderModels(provider);
    const current = this.config.providers[provider.id];
    if (!current || current.useCustomModelsList || !sameSource(provider, current)) {
      return;
    }
    this.sources.set(provider.id, provider);
    if (result.ok) {
      this.providerErrors.delete(provider.id);
      this.upstreamCache.set(provider.id, {
        modelIds: result.modelIds,
        fetchedAt: now,
      });
      return;
    }

    log.warn(`[catalog] upstream fetch failed for ${provider.id}: ${result.errorCode}`);
    this.providerErrors.set(provider.id, result.errorCode);
    if (cached && this.smartRouting.modelsCache.onUpstreamFail === "stale") {
      this.upstreamCache.set(provider.id, cached);
      return;
    }
    this.upstreamCache.set(provider.id, {
      modelIds: [],
      fetchedAt: now,
    });
  }

  private isAggregatableProvider(provider: Provider): boolean {
    if (provider.enabled === false) {
      return false;
    }
    if (provider.id === "official" && provider.mode === "passthrough") {
      return false;
    }
    return true;
  }

  private enabledProvidersInOrder(): Provider[] {
    const map = this.config.providers;
    const sorted = sortProviderMapKeys(map);
    return Object.values(sorted).filter(p => this.isAggregatableProvider(p));
  }

  private rebuildCatalog(): void {
    const providers = this.enabledProvidersInOrder();
    const sr = this.smartRouting;
    const draft: SmartRoutingCatalogEntry[] = [];
    const legacyAliasCounts = new Map<string, number>();

    for (const provider of providers) {
      const protocol = provider.providerType;
      const fetchedAt = Date.now();
      if (provider.useCustomModelsList) {
        this.providerErrors.delete(provider.id);
        const lines = provider.customModelsList ?? [];
        for (const line of lines) {
          const parsed = parseCustomModelLine(line);
          if (!parsed.id) {
            continue;
          }
          const publicId = buildPublicModelId(provider.id, parsed.id);
          const aliasHash = computeCanonicalAliasHash(
            provider.id,
            protocol,
            parsed.id,
            sr.aliasPrefix
          );
          const legacyAlias = parsed.alias !== parsed.id ? parsed.alias : undefined;
          if (legacyAlias) {
            legacyAliasCounts.set(legacyAlias, (legacyAliasCounts.get(legacyAlias) ?? 0) + 1);
          }
          draft.push({
            publicId,
            aliasHash,
            providerId: provider.id,
            ...(provider.name !== provider.id ? { providerDisplayName: provider.name } : {}),
            protocol,
            upstreamModelId: parsed.id,
            displayName: parsed.displayName !== parsed.id ? parsed.displayName : undefined,
            ...(legacyAlias ? { legacyAlias } : {}),
            source: "custom",
            fetchedAt,
          });
        }
        continue;
      }

      const cache = this.upstreamCache.get(provider.id);
      const modelIds = cache?.modelIds ?? [];
      for (const modelId of modelIds) {
        draft.push({
          publicId: buildPublicModelId(provider.id, modelId),
          aliasHash: computeCanonicalAliasHash(provider.id, protocol, modelId, sr.aliasPrefix),
          providerId: provider.id,
          ...(provider.name !== provider.id ? { providerDisplayName: provider.name } : {}),
          protocol,
          upstreamModelId: modelId,
          source: "upstream",
          fetchedAt: cache?.fetchedAt ?? fetchedAt,
        });
      }
    }

    this.entries = draft;
    this.publicIdIndex = new Map(draft.map(e => [e.publicId, e]));
    this.aliasIndex = new Map<string, SmartRoutingCatalogEntry>();

    for (const entry of draft) {
      this.aliasIndex.set(entry.aliasHash, entry);
      if (entry.legacyAlias) {
        const count = legacyAliasCounts.get(entry.legacyAlias) ?? 0;
        if (count === 1) {
          this.aliasIndex.set(entry.legacyAlias, entry);
        }
      }
    }

    void this.persistAliasRegistry();
    this.onRebuilt?.();
  }

  private applyIncludeFilter(entries: SmartRoutingCatalogEntry[]): SmartRoutingCatalogEntry[] {
    const sr = this.smartRouting;
    if (sr.include?.length) {
      return entries.filter(e => sr.include!.some(p => minimatch(e.publicId, p)));
    }
    return entries;
  }

  private applyRoutingFilters(entries: SmartRoutingCatalogEntry[]): SmartRoutingCatalogEntry[] {
    const filtered = this.applyIncludeFilter(entries);
    const sr = this.smartRouting;
    if (sr.exclude?.length) {
      return filtered.filter(e => !sr.exclude!.some(p => minimatch(e.publicId, p)));
    }
    return filtered;
  }

  private isEntryVisible(entry: SmartRoutingCatalogEntry): boolean {
    return this.applyRoutingFilters([entry]).length > 0;
  }
}
