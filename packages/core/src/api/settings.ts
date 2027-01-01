/**
 * Settings API — read and patch YAML config sections
 * GET /ccrelay/api/config
 * PATCH /ccrelay/api/config
 */

import * as http from "http";
import type { ProxyServer } from "../server/handler";
import { getDefaultRoutingSettings, resolveLoggingStoreBodies } from "../config";
import { resolveLogMaxBodyBytes } from "../config/logging";
import { sendJson, parseJsonBody } from "./index";
import {
  collectCodexModelsFromSmartRouting,
  syncCodexCatalogIfConfigured,
} from "./codexModelCatalog";

let serverInstance: ProxyServer | null = null;

export function setServer(server: ProxyServer | null): void {
  serverInstance = server;
}

function serverPatchRequiresRestart(
  data: Record<string, unknown>,
  configManager: { getConfigRawForApi(): Record<string, unknown> }
): boolean {
  const current =
    (configManager.getConfigRawForApi().server as Record<string, unknown> | undefined) ?? {};
  if ("port" in data && data.port !== undefined && data.port !== current.port) {
    return true;
  }
  if ("host" in data && data.host !== undefined && data.host !== current.host) {
    return true;
  }
  if ("autoStart" in data && data.autoStart !== undefined && data.autoStart !== current.autoStart) {
    return true;
  }
  return false;
}

const ALLOWED_SECTIONS = new Set([
  "logging",
  "concurrency",
  "server",
  "routing",
  "webSearch",
  "smartRouting",
  "experiments",
  "clientVersionDetection",
]);

/**
 * GET /ccrelay/api/config
 * Returns YAML settings sections (raw, no env-var expansion) plus `routingDefaults`:
 * bundled forward/block for the Settings UI (“restore defaults” preview before Save).
 */
export function handleGetConfig(_req: http.IncomingMessage, res: http.ServerResponse): void {
  if (!serverInstance) {
    sendJson(res, 503, { error: "Server not initialized" });
    return;
  }
  const configManager = serverInstance.getConfig();
  try {
    const raw = configManager.getConfigRawForApi();
    const logging = (raw.logging as Record<string, unknown>) ?? {};
    const bundled = getDefaultRoutingSettings();
    // A desktop may share config.yaml with the extension. Mask its opt-in in
    // the extension's API response without changing the user's stored choice.
    const experiments = { ...(raw.experiments as Record<string, unknown> | undefined) };
    if (!serverInstance.muse) {
      delete experiments.museAgent;
    }
    sendJson(res, 200, {
      ...raw,
      // The active leader may be a different application from the dashboard.
      experiments,
      availableExperiments: { museAgent: !!serverInstance.muse },
      logging: {
        ...logging,
        storeBodies: resolveLoggingStoreBodies(logging),
        maxBodyBytes: resolveLogMaxBodyBytes(logging),
      },
      routingDefaults: { forward: bundled.forward, block: bundled.block },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    sendJson(res, 500, { error: msg });
  }
}

/**
 * PATCH /ccrelay/api/config
 * Body: `{ section, data }` to deep-merge into that section (except routing reset below).
 * Use `{ section: "routing", resetRoutingDefaults: true }` to replace `forward` + `block` with
 * bundled defaults (no `data` required).
 */
export async function handlePatchConfig(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  if (!serverInstance) {
    sendJson(res, 503, { error: "Server not initialized" });
    return;
  }

  try {
    const body = await parseJsonBody<{
      section?: string;
      data?: Record<string, unknown>;
      resetRoutingDefaults?: boolean;
    }>(req);

    const section = body.section;
    if (!section || !ALLOWED_SECTIONS.has(section)) {
      sendJson(res, 400, {
        status: "error",
        message: `section must be one of: ${[...ALLOWED_SECTIONS].join(", ")}`,
      });
      return;
    }

    const configManager = serverInstance.getConfig();

    if (section === "routing" && body.resetRoutingDefaults === true) {
      const def = getDefaultRoutingSettings();
      const routingPayload: Record<string, unknown> = {
        forward: def.forward,
        block: def.block,
      };
      const result = configManager.updateConfigSection("routing", routingPayload, { merge: false });

      if (!result.ok) {
        sendJson(res, 400, { status: "error", message: result.error });
        return;
      }
      sendJson(res, 200, { status: "ok", restartRequired: false });
      return;
    }

    if (!body.data || typeof body.data !== "object") {
      sendJson(res, 400, { status: "error", message: "data is required" });
      return;
    }

    if (section === "experiments" && "museAgent" in body.data && !serverInstance.muse) {
      sendJson(res, 403, {
        status: "error",
        message: "Muse Code Agent requires the desktop app as leader",
      });
      return;
    }

    if (section === "logging" && "maxBodyBytes" in body.data) {
      const bytes = body.data.maxBodyBytes;
      if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 0) {
        sendJson(res, 400, {
          status: "error",
          message: "maxBodyBytes must be a non-negative integer",
        });
        return;
      }
    }

    // Body logging and retention are applied by the config change listener.
    const restartRequired =
      (section === "logging" && "database" in body.data) ||
      (section === "server" && serverPatchRequiresRestart(body.data, configManager));

    const result = configManager.updateConfigSection(
      section as
        | "logging"
        | "concurrency"
        | "server"
        | "routing"
        | "webSearch"
        | "smartRouting"
        | "experiments"
        | "clientVersionDetection",
      body.data
    );

    if (!result.ok) {
      sendJson(res, 400, { status: "error", message: result.error });
      return;
    }

    if (section === "smartRouting") {
      try {
        const catalog = serverInstance.getModelCatalog();
        if (catalog.isEnabled()) {
          await catalog.ensureReady();
          syncCodexCatalogIfConfigured(null, {
            models: collectCodexModelsFromSmartRouting(catalog.getAll(), undefined, {
              providers: serverInstance?.getConfig().providers,
              includeProviderPrefix:
                serverInstance.getConfig().smartRoutingConfig?.catalogProviderPrefix !== false,
            }),
          });
        }
      } catch {
        // Best-effort; catalog display names refresh on the next provider sync.
      }
    }

    sendJson(res, 200, { status: "ok", restartRequired });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    sendJson(res, 500, { status: "error", message: msg });
  }
}
