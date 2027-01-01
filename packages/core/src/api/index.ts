/**
 * API router for management endpoints
 * Routes: /ccrelay/api/*
 */

/* eslint-disable @typescript-eslint/naming-convention */
// API route paths use slashes and Content-Type header uses hyphen

import * as http from "http";
import type { ProxyServer } from "../server/handler";
import { handleStatus, setServer as setStatusServer } from "./status";
import {
  handleListProviders,
  handleAddProvider,
  handleDuplicateProvider,
  handleRenameProvider,
  handleDeleteProvider,
  handleExportProviders,
  handleImportProviders,
  handleReloadConfig,
  setServer as setProvidersServer,
} from "./providers";
import { handleSwitchProvider, setServer as setSwitchServer } from "./switch";
import {
  handleStorage,
  handleLogs,
  handleLogDetail,
  handleLogsBatch,
  handleDeleteLogs,
  handleClearLogs,
} from "./logs";
import { handleStats, handleClearStats, handleProviderStats } from "./stats";
import { handleVersion } from "./version";
import { handleUpdateCheck, handleTriggerUpdateCheck } from "./updateCheck";
import { handleQueueStats, handleClearQueue, setServer as setQueueServer } from "./queue";
import {
  handleGetClientConfig,
  handleModelProfiles,
  handleApplyClientConfig,
  setServer as setClientConfigServer,
} from "./clientConfig";
import { handleGetConfig, handlePatchConfig, setServer as setSettingsServer } from "./settings";
import {
  handleListApiKeys,
  handlePatchApiKeys,
  handleCreateApiKey,
  handlePatchApiKey,
  handleDeleteApiKey,
  handleGetApiKeySecret,
  handleApiKeyUsageList,
  handleApiKeyUsageDetail,
  setServer as setApiKeysServer,
} from "./apiKeys";
import {
  handleSmartRoutingCatalog,
  handleSmartRoutingRefresh,
  handleSmartRoutingAliasDrift,
  handleSmartRoutingAliasDriftApply,
  setServer as setSmartRoutingServer,
} from "./smartRouting";
import {
  handleWizardProbeModels,
  handleWizardEndpointTest,
  setServer as setWizardUpstreamServer,
} from "./wizardUpstream";
import { handleWizardRuleTest } from "./ruleTest";
import { handleProtocolDetect } from "./protocolDetect";
import {
  handleWebSearch,
  handleWebSearchStatus,
  handleWebFetch,
  setServer as setWebSearchServer,
} from "./webSearch";
import { sendJson } from "./httpJson";
import { getProxyServerForApi, setProxyServerForApi } from "./serverRef";
import { getUiAccessToken } from "../server/httpAccessGate";
import { ScopedLogger } from "../utils/logger";

const log = new ScopedLogger("API");

/**
 * Set the server instance for all API handlers
 */
export function setServer(server: ProxyServer): void {
  setProxyServerForApi(server);
  setStatusServer(server);
  setProvidersServer(server);
  setSwitchServer(server);
  setQueueServer(server);
  setClientConfigServer(server);
  setSettingsServer(server);
  setApiKeysServer(server);
  setSmartRoutingServer(server);
  setWizardUpstreamServer(server);
  setWebSearchServer(server);
}

/** Return this leader's UI access token (for followers to proxy dashboard auth). */
function handleUiToken(_req: http.IncomingMessage, res: http.ServerResponse): void {
  sendJson(res, 200, { token: getUiAccessToken() });
}

// API routes mapping
type ApiHandler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  params: Record<string, string>
) => void | Promise<void>;

const API_ROUTES: Record<string, ApiHandler> = {
  "/ccrelay/api/status": handleStatus,
  "/ccrelay/api/providers": handleListProviders,
  "/ccrelay/api/switch": handleSwitchProvider,
  "/ccrelay/api/logs": handleLogs,
  "/ccrelay/api/stats": handleStats,
  "/ccrelay/api/version": handleVersion,
  "/ccrelay/api/update-check": handleUpdateCheck,
  "/ccrelay/api/queue": handleQueueStats,
  "/ccrelay/api/internal/ui-token": handleUiToken,
};

/**
 * Check if a path is an API request
 */
export function isApiRequest(reqPath: string): boolean {
  return reqPath.startsWith("/ccrelay/api/");
}

/**
 * Handle API request
 * @returns true if the request was handled, false otherwise
 */
export function handleApiRequest(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  // Parse URL to get pathname without query string
  const fullUrl = req.url || "";
  const reqPath = fullUrl.split("?")[0]; // Remove query string for route matching
  const method = req.method || "GET";
  // Ensure path is an API request
  if (!isApiRequest(reqPath)) {
    return false;
  }

  // Handle OPTIONS preflight
  // Handle OPTIONS preflight
  if (method === "OPTIONS") {
    setCorsHeaders(res);
    res.writeHead(200);
    res.end();
    return true;
  }

  // Set CORS headers for all responses
  setCorsHeaders(res);

  if (reqPath === "/ccrelay/api/muse" || reqPath === "/ccrelay/api/muse/events") {
    const muse = getProxyServerForApi()?.muse;
    if (!muse) {
      sendJson(res, 404, { message: "Feature unavailable on this host" });
      return true;
    }
    void muse.handleRequest(req, res).catch(() => {
      if (!res.headersSent) {
        sendJson(res, 500, { message: "Muse request failed" });
      } else {
        res.end();
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/logs/storage" && (method === "GET" || method === "POST")) {
    void handleStorage(req, res);
    return true;
  }

  // Check for POST /ccrelay/api/logs/batch (full bodies for selected IDs)
  if (reqPath === "/ccrelay/api/logs/batch" && method === "POST") {
    handleLogsBatch(req, res).catch(err => {
      log.error("Error handling POST /logs/batch", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  // Check for /ccrelay/api/logs/:id pattern
  const logsIdMatch = reqPath.match(/^\/ccrelay\/api\/logs\/(\d+)$/);
  if (logsIdMatch && method === "GET") {
    handleLogDetail(req, res, { id: logsIdMatch[1] }).catch(err => {
      log.error("Error handling GET /logs/:id", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  // Check for DELETE /ccrelay/api/logs
  if (reqPath === "/ccrelay/api/logs" && method === "DELETE") {
    handleDeleteLogs(req, res).catch(err => {
      log.error("Error handling DELETE /logs", err);
      sendJson(res, 500, { error: "Internal server error" });
    });
    return true;
  }

  // Check for DELETE /ccrelay/api/stats
  if (reqPath === "/ccrelay/api/stats" && method === "DELETE") {
    handleClearStats(req, res).catch(err => {
      log.error("Error handling DELETE /stats", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  // Check for GET /ccrelay/api/stats/providers/:providerId
  const statsProviderMatch = reqPath.match(/^\/ccrelay\/api\/stats\/providers\/([^/]+)$/);
  if (statsProviderMatch && method === "GET") {
    handleProviderStats(req, res, { providerId: statsProviderMatch[1] }).catch(err => {
      log.error("Error handling GET /stats/providers/:id", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  // Check for DELETE /ccrelay/api/queue
  if (reqPath === "/ccrelay/api/queue" && method === "DELETE") {
    try {
      handleClearQueue(req, res);
    } catch (err) {
      log.error("Error handling DELETE /queue", err);
      sendJson(res, 500, { error: "Internal server error" });
    }
    return true;
  }

  // Check for POST /ccrelay/api/providers/duplicate
  if (reqPath === "/ccrelay/api/providers/duplicate" && method === "POST") {
    handleDuplicateProvider(req, res, {}).catch(err => {
      log.error("Error handling POST /providers/duplicate", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  // Check for POST /ccrelay/api/providers/rename
  if (reqPath === "/ccrelay/api/providers/rename" && method === "POST") {
    handleRenameProvider(req, res, {}).catch(err => {
      log.error("Error handling POST /providers/rename", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  // Check for POST /ccrelay/api/providers/export
  if (reqPath === "/ccrelay/api/providers/export" && method === "POST") {
    handleExportProviders(req, res, {}).catch(err => {
      log.error("Error handling POST /providers/export", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  // Check for POST /ccrelay/api/providers/import
  if (reqPath === "/ccrelay/api/providers/import" && method === "POST") {
    handleImportProviders(req, res, {}).catch(err => {
      log.error("Error handling POST /providers/import", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  // Check for POST /ccrelay/api/providers (add provider)
  if (reqPath === "/ccrelay/api/providers" && method === "POST") {
    handleAddProvider(req, res, {}).catch(err => {
      log.error("Error handling POST /providers", err);
      sendJson(res, 500, { error: "Internal server error" });
    });
    return true;
  }

  // Check for DELETE /ccrelay/api/providers/:id (any single path segment; validate in handler)
  const providersIdMatch = reqPath.match(/^\/ccrelay\/api\/providers\/([^/]+)$/);
  if (providersIdMatch && method === "DELETE") {
    handleDeleteProvider(req, res, { id: providersIdMatch[1] });
    return true;
  }

  // Check for POST /ccrelay/api/reload
  if (reqPath === "/ccrelay/api/reload" && method === "POST") {
    handleReloadConfig(req, res, {});
    return true;
  }

  if (reqPath === "/ccrelay/api/model-meta" && (method === "GET" || method === "POST")) {
    handleModelProfiles(req, res).catch(err => {
      log.error("Error handling model metadata", err);
      if (!res.headersSent) {
        sendJson(res, 500, {
          error:
            "Cannot load or save model settings. Check ~/.ccrelay/model-meta.json and the Codex catalog.",
        });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/client-config" && method === "GET") {
    handleGetClientConfig(req, res).catch(err => {
      log.error("Error handling GET /client-config", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/client-config/apply" && method === "POST") {
    handleApplyClientConfig(req, res).catch(err => {
      log.error("Error handling POST /client-config/apply", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/api-keys" && method === "GET") {
    handleListApiKeys(req, res).catch(err => {
      log.error("Error handling GET /api-keys", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/api-keys" && method === "PATCH") {
    handlePatchApiKeys(req, res).catch(err => {
      log.error("Error handling PATCH /api-keys", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/api-keys" && method === "POST") {
    handleCreateApiKey(req, res).catch(err => {
      log.error("Error handling POST /api-keys", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/api-keys/usage" && method === "GET") {
    handleApiKeyUsageList(req, res).catch(err => {
      log.error("Error handling GET /api-keys/usage", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  const apiKeySecretMatch = reqPath.match(/^\/ccrelay\/api\/api-keys\/([^/]+)\/secret$/);
  if (apiKeySecretMatch && method === "GET") {
    handleGetApiKeySecret(req, res, decodeURIComponent(apiKeySecretMatch[1]));
    return true;
  }

  const apiKeyUsageMatch = reqPath.match(/^\/ccrelay\/api\/api-keys\/([^/]+)\/usage$/);
  if (apiKeyUsageMatch && method === "GET") {
    handleApiKeyUsageDetail(req, res, decodeURIComponent(apiKeyUsageMatch[1])).catch(err => {
      log.error("Error handling GET /api-keys/:id/usage", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  const apiKeyIdMatch = reqPath.match(/^\/ccrelay\/api\/api-keys\/([^/]+)$/);
  if (apiKeyIdMatch && method === "PATCH") {
    handlePatchApiKey(req, res, decodeURIComponent(apiKeyIdMatch[1])).catch(err => {
      log.error("Error handling PATCH /api-keys/:id", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (apiKeyIdMatch && method === "DELETE") {
    handleDeleteApiKey(req, res, decodeURIComponent(apiKeyIdMatch[1]));
    return true;
  }

  if (reqPath === "/ccrelay/api/config" && method === "GET") {
    handleGetConfig(req, res);
    return true;
  }

  if (reqPath === "/ccrelay/api/config" && method === "PATCH") {
    handlePatchConfig(req, res).catch(err => {
      log.error("Error handling PATCH /config", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/web-search" && method === "GET") {
    try {
      handleWebSearchStatus(req, res);
    } catch (err) {
      log.error("Error handling GET /web-search", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    }
    return true;
  }

  if (reqPath === "/ccrelay/api/web-search" && method === "POST") {
    handleWebSearch(req, res).catch(err => {
      log.error("Error handling POST /web-search", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/web-fetch" && method === "POST") {
    handleWebFetch(req, res).catch(err => {
      log.error("Error handling POST /web-fetch", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/wizard/probe-models" && method === "POST") {
    handleWizardProbeModels(req, res).catch(err => {
      log.error("Error handling POST /wizard/probe-models", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/wizard/endpoint-test" && method === "POST") {
    handleWizardEndpointTest(req, res).catch(err => {
      log.error("Error handling POST /wizard/endpoint-test", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/wizard/protocol-detect" && method === "POST") {
    handleProtocolDetect(req, res).catch(err => {
      log.error("Error handling POST /wizard/protocol-detect", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/wizard/rule-test" && method === "POST") {
    handleWizardRuleTest(req, res).catch(err => {
      log.error("Error handling POST /wizard/rule-test", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/smart-routing/catalog" && method === "GET") {
    handleSmartRoutingCatalog(req, res);
    return true;
  }

  if (reqPath === "/ccrelay/api/smart-routing/refresh" && method === "POST") {
    handleSmartRoutingRefresh(req, res).catch(err => {
      log.error("Error handling POST /smart-routing/refresh", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/smart-routing/alias-drift" && method === "GET") {
    handleSmartRoutingAliasDrift(req, res);
    return true;
  }

  if (reqPath === "/ccrelay/api/smart-routing/alias-drift/apply" && method === "POST") {
    handleSmartRoutingAliasDriftApply(req, res).catch(err => {
      log.error("Error handling POST /smart-routing/alias-drift/apply", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  if (reqPath === "/ccrelay/api/update-check" && method === "POST") {
    handleTriggerUpdateCheck(req, res).catch(err => {
      log.error("Error handling POST /update-check", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      }
    });
    return true;
  }

  // Check for exact route matches
  if (API_ROUTES[reqPath]) {
    const handler = API_ROUTES[reqPath];
    const result = handler(req, res, {});
    // Handle async handlers
    if (result instanceof Promise) {
      result.catch(err => {
        log.error(`Error handling ${method} ${reqPath}`, err);
        if (!res.headersSent) {
          sendJson(res, 500, { error: "Internal server error" });
        }
      });
    }
    return true;
  }

  // Route not found
  sendJson(res, 404, { error: "API endpoint not found" });
  return true;
}

/**
 * Set CORS headers for response
 */
export function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key");
}

export { sendJson, parseJsonBody } from "./httpJson";

// Export handlers for direct use
export {
  handleStatus,
  handleListProviders,
  handleAddProvider,
  handleDuplicateProvider,
  handleRenameProvider,
  handleDeleteProvider,
  handleExportProviders,
  handleImportProviders,
  handleReloadConfig,
  handleSwitchProvider,
  handleLogs,
  handleLogDetail,
  handleLogsBatch,
  handleDeleteLogs,
  handleClearLogs,
  handleStats,
  handleVersion,
};

// Re-export setServer functions from individual modules
export { setServer as setStatusServer } from "./status";
export { setServer as setProvidersServer } from "./providers";
export { setServer as setSwitchServer } from "./switch";
