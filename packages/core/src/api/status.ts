/**
 * Status API endpoint
 * GET /ccrelay/api/status
 */

import * as http from "http";
import type { ProxyServer } from "../server/handler";
import type { RouterStatus } from "../types";
import { resolveEffectiveRoutingStatus } from "../server/smartRouting/virtualProvider";
import { getDatabase } from "../database";
import { eventLoopMonitor } from "../server/eventLoopMonitor";
import { sendJson } from "./index";

let serverInstance: ProxyServer | null = null;

/**
 * Set the server instance (called from extension.ts)
 */
export function setServer(server: ProxyServer): void {
  serverInstance = server;
}

/**
 * Handle GET /ccrelay/api/status
 */
export function handleStatus(
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  _params: Record<string, string>
): void {
  if (!serverInstance) {
    sendJson(res, 503, { error: "Server not initialized" });
    return;
  }

  const router = serverInstance.getRouter();
  const config = serverInstance.getConfig();
  const routing = resolveEffectiveRoutingStatus(config, router);

  const status: RouterStatus = {
    status: serverInstance.running ? "running" : "stopped",
    currentProvider: routing.currentProvider,
    providerName: routing.providerName,
    providerMode: routing.providerMode,
    port: config.port,
    host: config.host,
    configError: config.configError,
    dbAvailable: getDatabase().enabled,
    eventLoopLag: eventLoopMonitor.snapshot(),
  };

  sendJson(res, 200, status);
}
