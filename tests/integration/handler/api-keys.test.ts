/* eslint-disable @typescript-eslint/naming-convention -- HTTP headers and YAML keys */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import * as url from "url";
import * as yaml from "js-yaml";
import { ConfigManager } from "@/config";
import { initializeDatabase, resetDatabase, getDatabase } from "@/database";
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
import { MockProvider } from "../fixtures";

interface Harness {
  baseUrl: string;
  config: ConfigManager;
  close: () => Promise<void>;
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

describe("Integration: API key authentication", () => {
  let tmpHome: string;
  let originalHome: string | undefined;
  let mockOfficial: MockProvider;
  let mockGlm: MockProvider;
  let harness: Harness | undefined;

  beforeEach(async () => {
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-apikey-it-"));
    originalHome = process.env.HOME;
    process.env.HOME = tmpHome;
    mockOfficial = new MockProvider();
    mockGlm = new MockProvider();
    await mockOfficial.start();
    await mockGlm.start();
    mockOfficial.onPost("/v1/messages", {
      status: 200,
      body: {
        id: "msg_official",
        type: "message",
        role: "assistant",
        content: [{ type: "text", text: "ok" }],
        model: "claude-sonnet",
        usage: { input_tokens: 3, output_tokens: 2 },
      },
    });
    mockGlm.onPost("/v1/messages", {
      status: 200,
      body: {
        id: "msg_glm",
        type: "message",
        role: "assistant",
        content: [{ type: "text", text: "ok" }],
        model: "glm-5",
        usage: { input_tokens: 5, output_tokens: 1 },
      },
    });
  });

  afterEach(async () => {
    if (harness) {
      await harness.close();
      harness = undefined;
    }
    await mockOfficial.stop();
    await mockGlm.stop();
    resetDatabase();
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  async function startHarness(options: {
    apiKeysEnabled: boolean;
    concurrencyEnabled: boolean;
    smartRouting?: boolean;
    key?: {
      id: string;
      secret: string;
      allowAllProviders: boolean;
      providers: string[];
    };
  }): Promise<Harness> {
    const port = await freePort();
    const dbPath = path.join(tmpHome, ".ccrelay", `logs-${port}.db`);
    fs.mkdirSync(path.join(tmpHome, ".ccrelay"), { recursive: true });
    const key = options.key;
    fs.writeFileSync(
      path.join(tmpHome, ".ccrelay", "config.yaml"),
      yaml.dump({
        configVersion: "0.2.5",
        server: { port, host: "127.0.0.1", autoStart: true, apiBearerToken: "mgmt-token" },
        defaultProvider: "glm",
        providers: {
          official: {
            name: "Official",
            baseUrl: mockOfficial.baseUrl,
            mode: "inject",
            providerType: "anthropic",
            apiKey: "sk-official",
            useCustomModelsList: true,
            customModelsList: ["claude-sonnet"],
          },
          glm: {
            name: "GLM",
            baseUrl: mockGlm.baseUrl,
            mode: "inject",
            providerType: "anthropic",
            apiKey: "sk-glm",
            useCustomModelsList: true,
            customModelsList: ["glm-5"],
          },
        },
        routing: {
          forward: [{ path: "/v1/messages", provider: options.smartRouting ? "auto" : "glm" }],
          block: [],
        },
        concurrency: { enabled: options.concurrencyEnabled, maxWorkers: 2, maxQueueSize: 10 },
        logging: { storeBodies: false, database: { type: "sqlite", path: dbPath } },
        smartRouting: { enabled: options.smartRouting === true },
        apiKeys: {
          enabled: options.apiKeysEnabled,
          keys: key
            ? [
                {
                  id: key.id,
                  name: "laptop",
                  key: key.secret,
                  enabled: true,
                  allowAllProviders: key.allowAllProviders,
                  providers: key.providers,
                },
              ]
            : [],
        },
      }),
      "utf-8"
    );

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

    return {
      baseUrl: `http://127.0.0.1:${port}`,
      config,
      close: async () => {
        config.dispose();
        await db.close();
        await new Promise<void>((resolve, reject) => {
          server.close(err => (err ? reject(err) : resolve()));
        });
      },
    };
  }

  async function postMessages(baseUrl: string, headers: Record<string, string> = {}) {
    return fetch(`${baseUrl}/anthropic/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({
        model: "glm:glm-5",
        max_tokens: 16,
        messages: [{ role: "user", content: "hi" }],
      }),
    });
  }

  it("proxies without a key when the feature is off", async () => {
    harness = await startHarness({ apiKeysEnabled: false, concurrencyEnabled: false });
    const res = await postMessages(harness.baseUrl);
    expect(res.status).toBe(200);
  });

  it("returns 401 when the feature is on and the key is missing", async () => {
    harness = await startHarness({
      apiKeysEnabled: true,
      concurrencyEnabled: false,
      key: {
        id: "key_1",
        secret: "sk-ccrelay-live",
        allowAllProviders: true,
        providers: [],
      },
    });
    const res = await postMessages(harness.baseUrl);
    expect(res.status).toBe(401);
  });

  it("returns 403 when smart routing selects a disallowed provider", async () => {
    harness = await startHarness({
      apiKeysEnabled: true,
      concurrencyEnabled: false,
      smartRouting: true,
      key: {
        id: "key_1",
        secret: "sk-ccrelay-live",
        allowAllProviders: false,
        providers: ["glm"],
      },
    });
    const denied = await fetch(`${harness.baseUrl}/anthropic/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-ccrelay-api-key": "sk-ccrelay-live",
      },
      body: JSON.stringify({
        model: "official:claude-sonnet",
        max_tokens: 16,
        messages: [{ role: "user", content: "hi" }],
      }),
    });
    expect(denied.status).toBe(403);

    const allowed = await postMessages(harness.baseUrl, {
      "x-ccrelay-api-key": "sk-ccrelay-live",
    });
    expect(allowed.status).toBe(200);
  });

  it("records the key id on queued and direct requests", async () => {
    const key = {
      id: "key_metrics",
      secret: "sk-ccrelay-metrics",
      allowAllProviders: true,
      providers: [] as string[],
    };

    harness = await startHarness({
      apiKeysEnabled: true,
      concurrencyEnabled: true,
      key,
    });
    const queued = await postMessages(harness.baseUrl, { "x-api-key": key.secret });
    expect(queued.status).toBe(200);
    let usage = await getDatabase().getApiKeyUsage();
    expect(usage.find(row => row.apiKeyId === key.id)?.count).toBe(1);
    await harness.close();
    harness = undefined;

    harness = await startHarness({
      apiKeysEnabled: true,
      concurrencyEnabled: false,
      key,
    });
    const direct = await postMessages(harness.baseUrl, { "x-api-key": key.secret });
    expect(direct.status).toBe(200);
    usage = await getDatabase().getApiKeyUsage();
    expect(usage.find(row => row.apiKeyId === key.id)?.count).toBe(1);
  });
});
