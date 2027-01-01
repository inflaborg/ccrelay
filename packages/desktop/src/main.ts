/**
 * CCRelay desktop — Electron main process (system tray + shared core runtime)
 */

import { Menu, app, session } from "electron";
import * as path from "path";
import {
  Api,
  BUILD_HASH,
  BUILD_VERSION,
  CCRELAY_UI_HEADER_NAME,
  CCRELAY_UI_HEADER_VALUE,
  ConfigManager,
  GIT_HASH,
  LeaderElection,
  Logger,
  ProxyServer,
  setServerHost,
  loggingDatabaseConfigToDriver,
  setLogDatabaseDriverConfigResolver,
  setWebDistPath,
} from "@ccrelay/core";
import { MuseManager } from "@ccrelay/core/src/agent/muse/manager";
import { createTray } from "./tray";
import { initAutoUpdate } from "./autoUpdate";
import { showDashboardWindow } from "./window";
import {
  registerDashboardProtocolHandler,
  registerDashboardProtocolSchemes,
} from "./dashboardProtocol";

registerDashboardProtocolSchemes();

function registerLocalCcrelayRequestHeaders(configManager: ConfigManager): void {
  const port = configManager.port;
  const bindHost = configManager.host.trim();
  const urls: string[] = [
    `http://127.0.0.1:${port}/ccrelay/*`,
    `http://localhost:${port}/ccrelay/*`,
  ];
  if (bindHost && bindHost !== "127.0.0.1" && bindHost !== "localhost") {
    urls.push(`http://${bindHost}:${port}/ccrelay/*`);
  }

  session.defaultSession.webRequest.onBeforeSendHeaders({ urls }, (details, callback) => {
    const requestHeaders: Record<string, string | string[]> = {
      ...(details.requestHeaders as Record<string, string | string[]>),
      [CCRELAY_UI_HEADER_NAME]: CCRELAY_UI_HEADER_VALUE,
    };
    if (details.url.includes("/ccrelay/api/")) {
      requestHeaders.Authorization = `Bearer ${configManager.getApiBearerToken()}`;
    }
    callback({ requestHeaders });
  });
}

function resolveWebDist(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "web");
  }
  return path.join(__dirname, "..", "web");
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

if (process.platform === "darwin") {
  app.dock?.hide();
}

app.on("window-all-closed", () => {
  // Tray-driven app: BrowserWindow teardown must not terminate the process.
});

void app.whenReady().then(async () => {
  const logger = Logger.getInstance();
  logger.info(`[Desktop] App ready (pid=${process.pid})`);
  logger.info(
    `[Desktop] Build version=${BUILD_VERSION} buildHash=${BUILD_HASH} gitHash=${GIT_HASH}`
  );

  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(null);
  }

  setWebDistPath(resolveWebDist());
  registerDashboardProtocolHandler(resolveWebDist());

  const configManager = new ConfigManager();
  setLogDatabaseDriverConfigResolver(() => {
    const base = loggingDatabaseConfigToDriver(configManager.configValue.logging.database);
    if (base?.type === "postgres") {
      return base;
    }
    if (base?.type === "sqlite") {
      return { ...base, driver: base.driver === "cli" ? "cli" : "native" };
    }
    return {
      type: "sqlite",
      path: path.join(app.getPath("home"), ".ccrelay", "logs.db"),
      driver: "native",
    };
  });

  const leaderElection = new LeaderElection(configManager.port, configManager.host, () =>
    configManager.getApiBearerToken()
  );
  setServerHost("electron");
  const server = new ProxyServer(configManager, leaderElection, MuseManager);

  registerLocalCcrelayRequestHeaders(configManager);

  app.on("second-instance", () => {
    try {
      logger.info("[Desktop] Second instance attempted launch");
    } catch {
      console.log("[Desktop] Second instance attempted launch");
    }
    showDashboardWindow(server, configManager);
  });

  Api.setServer(server);

  try {
    await server.start();
  } catch (err: unknown) {
    logger.error("[Desktop] Failed to start server", err);
  }

  initAutoUpdate({
    beforeQuitForUpdate: () => server.stop(),
  });
  createTray(server, configManager);
  showDashboardWindow(server, configManager);
});
