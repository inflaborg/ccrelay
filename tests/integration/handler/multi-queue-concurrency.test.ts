import { afterEach, describe, expect, it } from "vitest";
import {
  anthropicBody,
  MockProvider,
  OK_MESSAGE,
  postJson,
  startRealServer,
  waitForPending,
  type RealServer,
} from "../fixtures";

describe("Integration: Multi-queue concurrency", () => {
  let mockDefault: MockProvider | undefined;
  let mockRoute: MockProvider | undefined;
  let mockRouteB: MockProvider | undefined;
  let server: RealServer | undefined;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = undefined;
    }
    for (const mock of [mockDefault, mockRoute, mockRouteB]) {
      if (mock) {
        await mock.stop();
      }
    }
    mockDefault = undefined;
    mockRoute = undefined;
    mockRouteB = undefined;
  });

  async function startTwoQueues(defaultWorkers: number, routeWorkers: number): Promise<void> {
    mockDefault = new MockProvider();
    mockRoute = new MockProvider();
    await mockDefault.start();
    await mockRoute.start();
    mockDefault.onPost("/v1/messages", { status: 200, body: OK_MESSAGE });
    mockRoute.onPost("/v1/messages", { status: 200, body: OK_MESSAGE });
    server = await startRealServer({
      defaultProvider: "plain",
      providers: {
        plain: { baseUrl: mockDefault.baseUrl, models: ["test-model"] },
        routed: { baseUrl: mockRoute.baseUrl, models: ["test-model"] },
      },
      forward: [
        { path: "/v1/messages", provider: "plain" },
        { path: "/anthropic/v1/messages", provider: "routed" },
      ],
      concurrency: {
        enabled: true,
        maxWorkers: defaultWorkers,
        maxQueueSize: 20,
        requestTimeout: 30,
        routes: [{ name: "anthropic", pattern: "^/anthropic/", maxWorkers: routeWorkers }],
      },
    });
  }

  it("IT15-01: processes default and route queue tasks concurrently", async () => {
    await startTwoQueues(2, 2);
    mockDefault!.pauseResponses();
    mockRoute!.pauseResponses();

    const pending = [
      postJson(server!.baseUrl, "/v1/messages", anthropicBody("d1")),
      postJson(server!.baseUrl, "/v1/messages", anthropicBody("d2")),
      postJson(server!.baseUrl, "/anthropic/v1/messages", anthropicBody("r1")),
      postJson(server!.baseUrl, "/anthropic/v1/messages", anthropicBody("r2")),
    ];

    await waitForPending(mockDefault!, 2);
    await waitForPending(mockRoute!, 2);
    expect(mockDefault!.getPendingRequests()).toHaveLength(2);
    expect(mockRoute!.getPendingRequests()).toHaveLength(2);

    mockDefault!.resumeResponses();
    mockRoute!.resumeResponses();
    const results = await Promise.all(pending);
    for (const result of results) {
      expect(result.status).toBe(200);
    }
  });

  it("IT15-02: keeps separate concurrency limits for each queue", async () => {
    await startTwoQueues(3, 2);
    mockDefault!.pauseResponses();
    mockRoute!.pauseResponses();

    const pending = [
      ...Array.from({ length: 4 }, (_, i) =>
        postJson(server!.baseUrl, "/v1/messages", anthropicBody(`d${i}`))
      ),
      ...Array.from({ length: 3 }, (_, i) =>
        postJson(server!.baseUrl, "/anthropic/v1/messages", anthropicBody(`r${i}`))
      ),
    ];

    await waitForPending(mockDefault!, 3);
    await waitForPending(mockRoute!, 2);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(mockDefault!.getPendingRequests()).toHaveLength(3);
    expect(mockRoute!.getPendingRequests()).toHaveLength(2);

    mockDefault!.resumeResponses();
    mockRoute!.resumeResponses();
    const results = await Promise.all(pending);
    for (const result of results) {
      expect(result.status).toBe(200);
    }
  });

  it("IT15-03: handles two route queues independently", async () => {
    mockDefault = new MockProvider();
    mockRoute = new MockProvider();
    mockRouteB = new MockProvider();
    await mockDefault.start();
    await mockRoute.start();
    await mockRouteB.start();
    mockDefault.onPost("/v1/messages", { status: 200, body: OK_MESSAGE });
    mockRoute.onPost("/v1/messages", { status: 200, body: OK_MESSAGE });
    mockRouteB.onPost("/v1/messages", { status: 200, body: OK_MESSAGE });
    server = await startRealServer({
      defaultProvider: "plain",
      providers: {
        plain: { baseUrl: mockDefault.baseUrl, models: ["test-model"] },
        anthropic: { baseUrl: mockRoute.baseUrl, models: ["test-model"] },
        openai: {
          baseUrl: mockRouteB.baseUrl,
          models: ["test-model"],
          providerType: "anthropic",
        },
      },
      forward: [
        { path: "/v1/messages", provider: "plain" },
        { path: "/anthropic/v1/messages", provider: "anthropic" },
        { path: "/openai/v1/messages", provider: "openai" },
      ],
      concurrency: {
        enabled: true,
        maxWorkers: 2,
        maxQueueSize: 20,
        requestTimeout: 30,
        routes: [
          { name: "anthropic", pattern: "^/anthropic/", maxWorkers: 1 },
          { name: "openai", pattern: "^/openai/", maxWorkers: 1 },
        ],
      },
    });

    mockRoute.pauseResponses();
    mockRouteB.pauseResponses();
    const pending = [
      postJson(server.baseUrl, "/anthropic/v1/messages", anthropicBody("a1")),
      postJson(server.baseUrl, "/anthropic/v1/messages", anthropicBody("a2")),
      postJson(server.baseUrl, "/openai/v1/messages", anthropicBody("b1")),
      postJson(server.baseUrl, "/openai/v1/messages", anthropicBody("b2")),
    ];
    await waitForPending(mockRoute, 1);
    await waitForPending(mockRouteB, 1);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(mockRoute.getPendingRequests()).toHaveLength(1);
    expect(mockRouteB.getPendingRequests()).toHaveLength(1);

    mockRoute.resumeResponses();
    mockRouteB.resumeResponses();
    const results = await Promise.all(pending);
    for (const result of results) {
      expect(result.status).toBe(200);
    }
  });

  it("IT16-01: does not block the default queue when the route queue is busy", async () => {
    await startTwoQueues(2, 1);
    mockRoute!.pauseResponses();

    const blocked = postJson(server!.baseUrl, "/anthropic/v1/messages", anthropicBody("route"));
    await waitForPending(mockRoute!, 1);

    const defaults = await Promise.all([
      postJson(server!.baseUrl, "/v1/messages", anthropicBody("d1")),
      postJson(server!.baseUrl, "/v1/messages", anthropicBody("d2")),
    ]);
    expect(defaults[0].status).toBe(200);
    expect(defaults[1].status).toBe(200);

    mockRoute!.resumeResponses();
    expect((await blocked).status).toBe(200);
  });

  it("IT16-02: tracks queue stats independently", async () => {
    await startTwoQueues(2, 1);
    mockDefault!.pauseResponses();
    mockRoute!.pauseResponses();

    const pending = [
      postJson(server!.baseUrl, "/v1/messages", anthropicBody("d1")),
      postJson(server!.baseUrl, "/v1/messages", anthropicBody("d2")),
      postJson(server!.baseUrl, "/anthropic/v1/messages", anthropicBody("r1")),
    ];
    await waitForPending(mockDefault!, 2);
    await waitForPending(mockRoute!, 1);

    const overview = server!.queue.getOverview();
    expect(overview.default?.activeWorkers).toBe(2);
    expect(overview.routes.anthropic?.activeWorkers).toBe(1);

    mockDefault!.resumeResponses();
    mockRoute!.resumeResponses();
    await Promise.all(pending);
  });
});
