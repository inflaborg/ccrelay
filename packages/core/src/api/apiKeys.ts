/**
 * API key management endpoints
 * GET/PATCH/POST /ccrelay/api/api-keys
 * PATCH/DELETE /ccrelay/api/api-keys/:id
 * GET /ccrelay/api/api-keys/:id/secret
 * GET /ccrelay/api/api-keys/usage
 * GET /ccrelay/api/api-keys/:id/usage
 */

import * as http from "http";
import type { ProxyServer } from "../server/handler";
import { maskApiKeyValue } from "../config/builders/api-keys";
import { getDatabase } from "../database";
import { emptyApiKeyDetailStats } from "../database/shared-utils";
import { sendJson, parseJsonBody } from "./httpJson";
import { parseStatsRangeSince } from "./stats";
import { rejectLogStorageApiIfNotLeader } from "./serverRef";

let serverInstance: ProxyServer | null = null;

export function setServer(server: ProxyServer): void {
  serverInstance = server;
}

function requireServer(res: http.ServerResponse): ProxyServer | null {
  if (!serverInstance) {
    sendJson(res, 503, { error: "Server not initialized" });
    return null;
  }
  return serverInstance;
}

function publicKeyRecord(
  record: {
    id: string;
    name: string;
    key: string;
    enabled: boolean;
    allowAllProviders: boolean;
    providers: string[];
    createdAt: number;
  },
  usage?: {
    count: number;
    successCount: number;
    errorCount: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalCacheTokens: number;
    lastUsed: number | null;
  }
) {
  return {
    id: record.id,
    name: record.name,
    keyMasked: maskApiKeyValue(record.key),
    enabled: record.enabled,
    allowAllProviders: record.allowAllProviders,
    providers: record.providers,
    createdAt: record.createdAt,
    requests: usage?.count ?? 0,
    successCount: usage?.successCount ?? 0,
    errorCount: usage?.errorCount ?? 0,
    totalInputTokens: usage?.totalInputTokens ?? 0,
    totalOutputTokens: usage?.totalOutputTokens ?? 0,
    totalCacheTokens: usage?.totalCacheTokens ?? 0,
    lastUsed: usage?.lastUsed ?? null,
  };
}

export async function handleListApiKeys(
  _req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  const server = requireServer(res);
  if (!server) {
    return;
  }
  const cfg = server.getConfig().apiKeysConfig;
  const db = getDatabase();
  const usageRows = db.enabled ? await db.getApiKeyUsage() : [];
  const usageById = new Map(usageRows.map(row => [row.apiKeyId, row]));
  sendJson(res, 200, {
    enabled: cfg.enabled,
    keys: cfg.keys.map(k => publicKeyRecord(k, usageById.get(k.id))),
  });
}

export async function handlePatchApiKeys(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  const server = requireServer(res);
  if (!server) {
    return;
  }
  const body = await parseJsonBody<{ enabled?: boolean }>(req);
  if (typeof body.enabled !== "boolean") {
    sendJson(res, 400, { error: "enabled must be a boolean" });
    return;
  }
  const result = server.getConfig().setApiKeysEnabled(body.enabled);
  if (!result.ok) {
    sendJson(res, 500, { error: result.error ?? "Failed to update apiKeys" });
    return;
  }
  sendJson(res, 200, { enabled: body.enabled });
}

export async function handleCreateApiKey(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  const server = requireServer(res);
  if (!server) {
    return;
  }
  const body = await parseJsonBody<{
    name?: string;
    allowAllProviders?: boolean;
    providers?: string[];
    enabled?: boolean;
  }>(req);
  const result = server.getConfig().createApiKey({
    name: typeof body.name === "string" ? body.name : "",
    allowAllProviders: body.allowAllProviders === true,
    providers: Array.isArray(body.providers) ? body.providers : [],
    enabled: body.enabled,
  });
  if (!result.ok) {
    sendJson(res, 400, { error: result.error });
    return;
  }
  sendJson(res, 201, {
    ...publicKeyRecord(result.record),
    key: result.record.key,
  });
}

export async function handlePatchApiKey(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string
): Promise<void> {
  const server = requireServer(res);
  if (!server) {
    return;
  }
  const body = await parseJsonBody<{
    name?: string;
    enabled?: boolean;
    allowAllProviders?: boolean;
    providers?: string[];
  }>(req);
  const result = server.getConfig().updateApiKey(id, {
    ...(typeof body.name === "string" ? { name: body.name } : {}),
    ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
    ...(typeof body.allowAllProviders === "boolean"
      ? { allowAllProviders: body.allowAllProviders }
      : {}),
    ...(Array.isArray(body.providers) ? { providers: body.providers } : {}),
  });
  if (!result.ok) {
    sendJson(res, result.error === "API key not found" ? 404 : 400, { error: result.error });
    return;
  }
  sendJson(res, 200, publicKeyRecord(result.record));
}

export function handleDeleteApiKey(
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string
): void {
  const server = requireServer(res);
  if (!server) {
    return;
  }
  const result = server.getConfig().deleteApiKey(id);
  if (!result.ok) {
    sendJson(res, result.error === "API key not found" ? 404 : 500, {
      error: result.error ?? "Failed to delete API key",
    });
    return;
  }
  sendJson(res, 200, { ok: true });
}

export function handleGetApiKeySecret(
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string
): void {
  const server = requireServer(res);
  if (!server) {
    return;
  }
  const record = server.getConfig().getApiKeyById(id);
  if (!record) {
    sendJson(res, 404, { error: "API key not found" });
    return;
  }
  sendJson(res, 200, { id: record.id, key: record.key });
}

export async function handleApiKeyUsageList(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  if (rejectLogStorageApiIfNotLeader(res)) {
    return;
  }
  const db = getDatabase();
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  const range = url.searchParams.get("range") || "all";
  const since = parseStatsRangeSince(range);
  if (!db.enabled) {
    sendJson(res, 200, { dbAvailable: false, usage: [] });
    return;
  }
  const usage = await db.getApiKeyUsage(since ? { since } : undefined);
  sendJson(res, 200, { dbAvailable: true, usage });
}

export async function handleApiKeyUsageDetail(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  id: string
): Promise<void> {
  if (rejectLogStorageApiIfNotLeader(res)) {
    return;
  }
  const server = requireServer(res);
  if (!server) {
    return;
  }
  if (!server.getConfig().getApiKeyById(id)) {
    sendJson(res, 404, { error: "API key not found" });
    return;
  }
  const db = getDatabase();
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  const range = url.searchParams.get("range") || "all";
  const since = parseStatsRangeSince(range);
  if (!db.enabled) {
    sendJson(res, 200, { dbAvailable: false, ...emptyApiKeyDetailStats(id) });
    return;
  }
  const stats = await db.getApiKeyStats(id, since ? { since } : undefined);
  sendJson(res, 200, { dbAvailable: true, ...stats });
}
