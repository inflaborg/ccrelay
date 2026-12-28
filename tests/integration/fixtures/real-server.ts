/**
 * Real proxy harness for integration tests.
 * Wires ConfigManager, Router, RequestHandler, QueueManager, and ProxyExecutor
 * the same way production does, against a temporary HOME.
 */

/* eslint-disable @typescript-eslint/naming-convention -- HTTP headers and YAML keys */

import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import * as url from "url";
import * as yaml from "js-yaml";
import { expect, vi } from "vitest";
import { ConfigManager } from "@/config";
import { initializeDatabase, resetDatabase, type LogDatabase } from "@/database";
import { Router } from "@/server/router";
import { ModelCatalog } from "@/server/smartRouting/modelCatalog";
import { QueueManager } from "@/server/queueManager";
import { ProxyExecutor } from "@/server/proxy/executor";
import { ResponseLogger } from "@/server/responseLogger";
import { RequestHandler } from "@/server/request";
import { InterceptorRegistry } from "@/server/interceptor";
import {
  authenticateProxyRequest,
  collectCcrelaySecrets,
  stripCcrelaySecretsFromHeaders,
  writeProxyAuthError,
  type ProxyAuthSuccess,
} from "@/server/apiKeyAuth";
import type { ConcurrencyConfigInput } from "@/types";

export interface RealServerProvider {
  baseUrl: string;
  models?: string[];
  name?: string;
  apiKey?: string;
  providerType?: string;
}

export interface RealServerOptions {
  providers: Record<string, RealServerProvider>;
  defaultProvider: string;
  forward?: Array<{ path: string; provider: string }>;
  concurrency?: ConcurrencyConfigInput;
  smartRouting?: boolean;
  apiKeys?: { enabled: boolean; keys: unknown[] };
}

export interface RealServer {
  baseUrl: string;
  config: ConfigManager;
  queue: QueueManager;
  db: LogDatabase;
  updateConcurrency(next: ConcurrencyConfigInput): void;
  waitForIdle(): Promise<void>;
  close(): Promise<void>;
}

interface YamlConfig {
  configVersion: string;
  server: { port: number; host: string; autoStart: boolean; apiBearerToken: string };
  defaultProvider: string;
  providers: Record<string, Record<string, unknown>>;
  routing: { forward: Array<{ path: string; provider: string }>; block: unknown[] };
  concurrency: ConcurrencyConfigInput;
  logging: { storeBodies: boolean; database: { type: "sqlite"; path: string } };
  smartRouting: { enabled: boolean };
  apiKeys: { enabled: boolean; keys: unknown[] };
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close(err => (err ? reject(err) : resolve(port)));
    });
    server.on("error", reject);
  });
}

function restoreHome(originalHome: string | undefined): void {
  if (originalHome === undefined) {
    delete process.env.HOME;
  } else {
    process.env.HOME = originalHome;
  }
}

function queuesIdle(queue: QueueManager): boolean {
  const overview = queue.getOverview();
  if (!overview.enabled) {
    return true;
  }
  const snapshots = [overview.default, ...Object.values(overview.routes)].filter(
    (entry): entry is NonNullable<typeof entry> => entry !== null && entry !== undefined
  );
  return snapshots.every(stats => stats.activeWorkers === 0 && stats.queueLength === 0);
}

export async function startRealServer(options: RealServerOptions): Promise<RealServer> {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-it-"));
  const originalHome = process.env.HOME;
  process.env.HOME = tmpHome;

  const port = await freePort();
  const ccrelayDir = path.join(tmpHome, ".ccrelay");
  const dbPath = path.join(ccrelayDir, `logs-${port}.db`);
  const configPath = path.join(ccrelayDir, "config.yaml");
  fs.mkdirSync(ccrelayDir, { recursive: true });

  const yamlConfig: YamlConfig = {
    configVersion: "0.2.5",
    server: { port, host: "127.0.0.1", autoStart: true, apiBearerToken: "mgmt-token" },
    defaultProvider: options.defaultProvider,
    providers: Object.fromEntries(
      Object.entries(options.providers).map(([id, provider]) => [
        id,
        {
          name: provider.name ?? id,
          baseUrl: provider.baseUrl,
          mode: "inject",
          providerType: provider.providerType ?? "anthropic",
          apiKey: provider.apiKey ?? `sk-${id}`,
          useCustomModelsList: Boolean(provider.models?.length),
          customModelsList: provider.models ?? [],
        },
      ])
    ),
    routing: {
      forward: options.forward ?? [
        { path: "/anthropic/v1/messages", provider: options.defaultProvider },
        { path: "/v1/messages", provider: options.defaultProvider },
      ],
      block: [],
    },
    concurrency: options.concurrency ?? { enabled: false, maxWorkers: 3 },
    logging: { storeBodies: false, database: { type: "sqlite", path: dbPath } },
    smartRouting: { enabled: options.smartRouting === true },
    apiKeys: options.apiKeys ?? { enabled: false, keys: [] },
  };

  const writeConfig = (): void => {
    fs.writeFileSync(configPath, yaml.dump(yamlConfig), "utf-8");
  };
  writeConfig();

  resetDatabase();
  const db = initializeDatabase({ type: "sqlite", path: dbPath });
  await db.initialize(true, false);

  const config = new ConfigManager();
  const router = new Router(config);
  const catalog = new ModelCatalog(config);
  if (catalog.isEnabled()) {
    await catalog.ensureReady();
  }
  const responseLogger = new ResponseLogger(db);
  const executor = new ProxyExecutor(responseLogger);
  executor.setExecuteFn(task => executor.execute(task));
  executor.setModelCatalog(catalog);
  executor.setUpstreamTimeoutProvider(() => config.upstreamTimeoutMs);
  const queue = new QueueManager(config);
  queue.setExecutor(task => executor.execute(task));
  const handler = new RequestHandler(
    router,
    config,
    catalog,
    queue,
    executor,
    db,
    responseLogger,
    new InterceptorRegistry()
  );

  const server = http.createServer((req, res) => {
    const parsedUrl = url.parse(req.url || "", true);
    const reqPath = parsedUrl.pathname || "";
    const method = req.method || "GET";
    const apiKeys = config.apiKeysConfig;
    let proxyAuth: ProxyAuthSuccess = { ok: true };
    if (apiKeys.enabled) {
      const auth = authenticateProxyRequest(req.headers, apiKeys, config.getApiBearerToken());
      if (!auth.ok) {
        writeProxyAuthError(res, 401, method, reqPath, "Valid CCRelay API key required");
        return;
      }
      proxyAuth = auth;
      stripCcrelaySecretsFromHeaders(
        req.headers,
        collectCcrelaySecrets(apiKeys, config.getApiBearerToken())
      );
    }
    handler.handle(req, res, reqPath, parsedUrl, proxyAuth);
  });

  await new Promise<void>((resolve, reject) => {
    server.listen(port, "127.0.0.1", () => resolve());
    server.on("error", reject);
  });

  const waitForIdle = async (): Promise<void> => {
    await vi.waitFor(() => {
      expect(queuesIdle(queue)).toBe(true);
    });
  };

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    config,
    queue,
    db,
    updateConcurrency(next: ConcurrencyConfigInput): void {
      yamlConfig.concurrency = next;
      writeConfig();
      config.reload();
      queue.reloadFromConfig();
    },
    waitForIdle,
    close: async () => {
      server.closeAllConnections();
      try {
        await waitForIdle();
      } catch {
        // Still tear down if a worker is stuck; the test itself should have asserted idle.
      }
      await new Promise<void>((resolve, reject) => {
        server.close(err => (err ? reject(err) : resolve()));
      });
      config.dispose();
      await db.close();
      resetDatabase();
      restoreHome(originalHome);
      fs.rmSync(tmpHome, { recursive: true, force: true });
    },
  };
}

export async function postJson(
  baseUrl: string,
  reqPath: string,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: unknown; headers: Headers }> {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

export function anthropicBody(content = "hi"): Record<string, unknown> {
  return {
    model: "test-model",
    max_tokens: 16,
    messages: [{ role: "user", content }],
  };
}
