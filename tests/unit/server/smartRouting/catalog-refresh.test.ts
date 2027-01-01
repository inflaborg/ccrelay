import { it, expect, vi } from "vitest";
import { ModelCatalog } from "@/server/smartRouting/modelCatalog";
import { fetchProviderModels } from "@/server/smartRouting/fetchProviderModels";
import type { ConfigManager } from "@/config";
vi.mock("@/server/smartRouting/fetchProviderModels", () => ({ fetchProviderModels: vi.fn() }));
it("uses the TTL on reads, bypasses it on manual refresh, and invalidates a changed endpoint", async () => {
  vi.useFakeTimers();
  try {
    const providers = {
      test: {
        id: "test",
        providerType: "openai",
        enabled: true,
        mode: "inject",
        baseUrl: "https://example.org",
      },
    };
    const fetch = vi.mocked(fetchProviderModels);
    for (const model of ["one", "two", "three", "four"]) {
      fetch.mockResolvedValueOnce({ ok: true, modelIds: [model] });
    }
    const catalog = new ModelCatalog({
      providers,
      configValue: {
        smartRouting: {
          enabled: true,
          aliasPrefix: "claude-",
          modelsCache: { ttlSeconds: 600, onUpstreamFail: "stale" },
        },
      },
      onConfigChanged: vi.fn(),
    } as unknown as ConfigManager);
    await catalog.ensureReady();
    await catalog.ensureReady();
    expect(fetch).toHaveBeenCalledTimes(1);
    await catalog.refreshAll(true);
    expect(catalog.getAll()[0].upstreamModelId).toBe("two");
    vi.advanceTimersByTime(601000);
    await catalog.ensureReady();
    expect(catalog.getAll()[0].upstreamModelId).toBe("three");
    providers.test = { ...providers.test, baseUrl: "https://other.example.org" };
    await catalog.refreshAll();
    expect(catalog.getAll()[0].upstreamModelId).toBe("four");
  } finally {
    vi.useRealTimers();
  }
});
