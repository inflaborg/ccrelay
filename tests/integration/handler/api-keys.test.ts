/* eslint-disable @typescript-eslint/naming-convention -- HTTP headers and YAML keys */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockProvider, postJson, startRealServer, type RealServer } from "../fixtures";

describe("Integration: API key authentication", () => {
  let mockOfficial: MockProvider;
  let mockGlm: MockProvider;
  let harness: RealServer | undefined;

  beforeEach(async () => {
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
  }): Promise<RealServer> {
    const key = options.key;
    return startRealServer({
      defaultProvider: "glm",
      providers: {
        official: {
          name: "Official",
          baseUrl: mockOfficial.baseUrl,
          models: ["claude-sonnet"],
          apiKey: "sk-official",
        },
        glm: {
          name: "GLM",
          baseUrl: mockGlm.baseUrl,
          models: ["glm-5"],
          apiKey: "sk-glm",
        },
      },
      forward: [
        { path: "/anthropic/v1/messages", provider: options.smartRouting ? "auto" : "glm" },
      ],
      concurrency: { enabled: options.concurrencyEnabled, maxWorkers: 2, maxQueueSize: 10 },
      smartRouting: options.smartRouting,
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
    });
  }

  async function postMessages(baseUrl: string, headers: Record<string, string> = {}) {
    return postJson(
      baseUrl,
      "/anthropic/v1/messages",
      {
        model: "glm:glm-5",
        max_tokens: 16,
        messages: [{ role: "user", content: "hi" }],
      },
      headers
    );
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
    const denied = await postJson(
      harness.baseUrl,
      "/anthropic/v1/messages",
      {
        model: "official:claude-sonnet",
        max_tokens: 16,
        messages: [{ role: "user", content: "hi" }],
      },
      { "x-ccrelay-api-key": "sk-ccrelay-live" }
    );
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
    await vi.waitFor(async () => {
      const usage = await harness!.db.getApiKeyUsage();
      expect(usage.find(row => row.apiKeyId === key.id)?.count).toBe(1);
    });
    await harness.close();
    harness = undefined;

    harness = await startHarness({
      apiKeysEnabled: true,
      concurrencyEnabled: false,
      key,
    });
    const direct = await postMessages(harness.baseUrl, { "x-api-key": key.secret });
    expect(direct.status).toBe(200);
    await vi.waitFor(async () => {
      const usage = await harness!.db.getApiKeyUsage();
      expect(usage.find(row => row.apiKeyId === key.id)?.count).toBe(1);
    });
  });
});
