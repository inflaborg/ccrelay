/**
 * Request routing logic for CCRelay
 */

import { isGoogleAIPlatform } from "../shared/googleAIPlatform";
import type { Provider } from "../types";
import { ConfigManager } from "../config";
import { minimatch } from "../utils/helpers";
import {
  SMART_ROUTING_PROVIDER_ID,
  SMART_ROUTING_VIRTUAL_PROVIDER,
} from "./smartRouting/virtualProvider";

// Callback type for provider changes
type ProviderChangeCallback = (providerId: string) => void;

/** Unified routing result */
export type RouteResult =
  | { type: "block"; response: string; code: number }
  | { type: "forward"; provider: Provider; isRouted: boolean; forwardRuleProvider: string }
  | { type: "not_found" };

export class Router {
  private config: ConfigManager;
  private currentProviderId: string;
  private providerChangeCallbacks: Set<ProviderChangeCallback> = new Set();

  constructor(config: ConfigManager) {
    this.config = config;
    this.currentProviderId = config.getCurrentProviderId();
  }

  getCurrentProviderId(): string {
    const active = this.config.getProvider(this.currentProviderId);
    return active && active.enabled !== false ? active.id : this.config.defaultProvider;
  }

  /**
   * Set current provider ID without persisting (for follower sync from leader)
   */
  setCurrentProviderId(id: string): void {
    if (
      this.config.getProvider(id) &&
      this.config.getProvider(id)?.enabled !== false &&
      this.currentProviderId !== id
    ) {
      this.currentProviderId = id;
      this.notifyProviderChange(id);
    }
  }

  getCurrentProvider(): Provider | undefined {
    const provider = this.config.getProvider(this.getCurrentProviderId());
    return provider?.enabled === false ? undefined : provider;
  }

  async switchProvider(id: string): Promise<boolean> {
    if (!this.config.getProvider(id) || this.config.getProvider(id)?.enabled === false) {
      return false;
    }
    await this.config.setCurrentProviderId(id);
    if (this.currentProviderId !== id) {
      this.currentProviderId = id;
      this.notifyProviderChange(id);
    }
    return true;
  }

  /**
   * Register a callback for provider changes
   */
  onProviderChanged(callback: ProviderChangeCallback): void {
    this.providerChangeCallbacks.add(callback);
  }

  /**
   * Unregister a provider change callback
   */
  offProviderChanged(callback: ProviderChangeCallback): void {
    this.providerChangeCallbacks.delete(callback);
  }

  /**
   * Notify all registered callbacks of provider change
   */
  private notifyProviderChange(providerId: string): void {
    for (const callback of this.providerChangeCallbacks) {
      try {
        callback(providerId);
      } catch {
        // Ignore callback errors
      }
    }
  }

  isSmartRoutingActive(): boolean {
    return this.config.configValue?.smartRouting?.enabled === true;
  }

  /** Current route id for rule conditions: `smart-routing` while smart routing is on. */
  getEffectiveProviderId(): string {
    return this.isSmartRoutingActive() ? SMART_ROUTING_PROVIDER_ID : this.getCurrentProviderId();
  }

  /**
   * Unified routing: block → forward → not_found.
   * Block uses path glob plus optional filters on the effective provider id:
   * - condition.providers: when non-empty, require the id to be listed (skip otherwise).
   * - condition.providerNot: skip when the id is listed.
   * Forward matches first rule. provider="auto" defers to smart routing when it is on
   * (the placeholder provider is replaced once the request model is known); otherwise
   * it uses the current provider. Unmatched paths return not_found (404).
   */
  resolve(path: string): RouteResult {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;

    // 1. Block rules (first match wins)
    for (const rule of this.config.blockRules) {
      if (!minimatch(normalizedPath, rule.path)) {
        continue;
      }
      const currentId = this.getEffectiveProviderId();
      const cond = rule.condition;
      if (cond?.providers && cond.providers.length > 0) {
        if (!cond.providers.includes(currentId)) {
          continue;
        }
      }
      if (cond?.providerNot && cond.providerNot.length > 0) {
        if (cond.providerNot.includes(currentId)) {
          continue;
        }
      }
      return { type: "block", response: rule.response, code: rule.code };
    }

    // 2. Forward rules (first match wins)
    for (const rule of this.config.forwardRules) {
      if (!minimatch(normalizedPath, rule.path)) {
        continue;
      }
      const provider = this.resolveProvider(rule.provider);
      if (provider) {
        return {
          type: "forward",
          provider,
          isRouted: rule.provider !== "auto",
          forwardRuleProvider: rule.provider,
        };
      }
    }

    // 3. Fallback: 404
    return { type: "not_found" };
  }

  /**
   * Resolve a provider by ID. "auto" → current provider.
   * Falls back through current → first available.
   */
  private resolveProvider(providerId: string): Provider | undefined {
    if (providerId === "auto") {
      if (this.isSmartRoutingActive()) {
        return SMART_ROUTING_VIRTUAL_PROVIDER;
      }
      return this.getCurrentProvider() ?? this.getFirstProvider();
    }
    const provider = this.config.getProvider(providerId);
    if (provider?.enabled === false) {
      return undefined;
    }
    return provider ?? this.getCurrentProvider() ?? this.getFirstProvider();
  }

  private getFirstProvider(): Provider | undefined {
    return Object.values(this.config.providers).find(p => p.enabled !== false);
  }

  /**
   * Prepare headers for the target provider
   */
  prepareHeaders(
    originalHeaders: Record<string, string>,
    provider: Provider
  ): Record<string, string> {
    return prepareProviderHeaders(originalHeaders, provider);
  }

  /**
   * Prepare request body (handle model mapping)
   * Note: This method is deprecated, use BodyProcessor.applyModelMapping instead
   */
  prepareBody(body: Buffer, provider: Provider): Buffer {
    if (!body || body.length === 0) {
      return body;
    }
    if (provider.modelMappingEnabled === false) {
      return body;
    }
    if (!provider.modelMap || provider.modelMap.length === 0) {
      return body;
    }

    try {
      const data = JSON.parse(body.toString("utf8")) as Record<string, unknown>;
      if (typeof data.model === "string") {
        const originalModel = data.model;
        // Find matching pattern in model map array
        for (const entry of provider.modelMap) {
          if (entry.pattern === originalModel) {
            data.model = entry.model;
            return Buffer.from(JSON.stringify(data), "utf8");
          }
          // Check wildcard patterns
          if (entry.pattern.includes("*")) {
            const patternRegex = new RegExp(
              "^" + entry.pattern.replace(/\*/g, ".*").replace(/\?/g, ".") + "$"
            );
            if (patternRegex.test(originalModel)) {
              data.model = entry.model;
              return Buffer.from(JSON.stringify(data), "utf8");
            }
          }
        }
      }
    } catch {
      // Invalid JSON, return as-is
    }

    return body;
  }

  /**
   * Build target URL for the provider
   */
  getTargetUrl(path: string, provider: Provider): string {
    return buildProviderTargetUrl(path, provider);
  }
}

/** Copy client headers, inject provider auth, then apply `provider.headers`. */
export function prepareProviderHeaders(
  originalHeaders: Record<string, string>,
  provider: Provider
): Record<string, string> {
  const headers: Record<string, string> = {};

  for (const [key, value] of Object.entries(originalHeaders)) {
    const lowerKey = key.toLowerCase();
    if (lowerKey !== "host" && lowerKey !== "content-length") {
      headers[key] = value;
    }
  }

  if (provider.mode === "inject") {
    const vertex = isGoogleAIPlatform(provider.baseUrl);
    for (const name of Object.keys(headers)) {
      const lower = name.toLowerCase();
      if (
        lower === "authorization" ||
        lower === "x-api-key" ||
        (vertex && lower === "x-goog-api-key")
      ) {
        delete headers[name];
      }
    }

    if (provider.apiKey) {
      const authHeader = vertex ? "x-goog-api-key" : provider.authHeader || "authorization";
      if (authHeader.toLowerCase() === "authorization") {
        headers["authorization"] = `Bearer ${provider.apiKey}`;
      } else if (authHeader.toLowerCase() === "x-api-key") {
        headers["x-api-key"] = provider.apiKey;
      } else {
        headers[authHeader] = provider.apiKey;
      }
    }
  }

  if (provider.headers) {
    for (const [key, value] of Object.entries(provider.headers)) {
      headers[key] = value;
    }
  }

  return headers;
}

export function buildProviderTargetUrl(path: string, provider: Provider): string {
  const baseUrl = provider.baseUrl.replace(/\/$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${baseUrl}${normalizedPath}`;
}
