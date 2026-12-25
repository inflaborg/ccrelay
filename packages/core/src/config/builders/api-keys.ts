import type { ApiKeyRecord, ApiKeysConfig } from "../../types";

export const API_KEY_PREFIX = "sk-ccrelay-";

export const DEFAULT_API_KEYS_CONFIG: ApiKeysConfig = {
  enabled: false,
  keys: [],
};

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseProviderList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const id = asNonEmptyString(entry);
    if (!id || seen.has(id)) {
      continue;
    }
    seen.add(id);
    out.push(id);
  }
  return out;
}

function parseApiKeyRecord(raw: unknown): ApiKeyRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const id = asNonEmptyString(obj.id);
  const name = asNonEmptyString(obj.name);
  const key = asNonEmptyString(obj.key);
  if (!id || !name || !key) {
    return null;
  }
  const createdAt =
    typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt)
      ? obj.createdAt
      : typeof obj.created_at === "number" && Number.isFinite(obj.created_at)
        ? obj.created_at
        : Date.now();
  const allowAllProviders = obj.allowAllProviders === true || obj.allow_all_providers === true;
  return {
    id,
    name,
    key,
    enabled: obj.enabled !== false,
    allowAllProviders,
    providers: allowAllProviders ? [] : parseProviderList(obj.providers),
    createdAt,
  };
}

/**
 * Validate `apiKeys` from disk. Bad entries are skipped. `enabled: true` is kept
 * even when every key is invalid, so a broken list cannot turn auth off.
 */
export function buildApiKeysConfig(raw: unknown): ApiKeysConfig {
  if (raw === undefined || raw === null) {
    return { ...DEFAULT_API_KEYS_CONFIG, keys: [] };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { enabled: false, keys: [] };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled === true;
  const keys: ApiKeyRecord[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const seenKeys = new Set<string>();
  if (Array.isArray(obj.keys)) {
    for (const entry of obj.keys) {
      const rec = parseApiKeyRecord(entry);
      if (!rec) {
        continue;
      }
      if (seenIds.has(rec.id) || seenNames.has(rec.name.toLowerCase()) || seenKeys.has(rec.key)) {
        continue;
      }
      seenIds.add(rec.id);
      seenNames.add(rec.name.toLowerCase());
      seenKeys.add(rec.key);
      keys.push(rec);
    }
  }
  return { enabled, keys };
}

export function maskApiKeyValue(key: string): string {
  if (key.length <= 8) {
    return "********";
  }
  return `${key.slice(0, 12)}***${key.slice(-4)}`;
}
