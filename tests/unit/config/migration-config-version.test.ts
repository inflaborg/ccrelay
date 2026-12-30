import { describe, expect, it } from "vitest";
import {
  applyConcurrencyRequestTimeoutMigration,
  isStockOfficialProvider,
  needsConfigUpgrade,
  prepareConfigUpgrade025,
  removeUnusedStockOfficial,
} from "@/config/migration";
import { CONFIG_VERSION, LEGACY_CONCURRENCY_REQUEST_TIMEOUT } from "@/config/defaults";

const STOCK_OFFICIAL = {
  name: "Claude Official",
  baseUrl: "https://api.anthropic.com",
  mode: "passthrough",
  providerType: "anthropic",
  enabled: true,
};

describe("needsConfigUpgrade", () => {
  it("returns true when configVersion is missing", () => {
    expect(needsConfigUpgrade(null)).toBe(true);
  });

  it("returns true for versions below 0.3.7", () => {
    expect(needsConfigUpgrade("0.2.0")).toBe(true);
    expect(needsConfigUpgrade("0.2.5")).toBe(true);
    expect(needsConfigUpgrade("0.3.0")).toBe(true);
  });

  it("returns false for 0.3.7 and above", () => {
    expect(needsConfigUpgrade("0.3.7")).toBe(false);
    expect(needsConfigUpgrade("0.4.0")).toBe(false);
  });
});

describe("applyConcurrencyRequestTimeoutMigration", () => {
  it("migrates legacy default 60 to 0", () => {
    const raw: Record<string, unknown> = {
      concurrency: { enabled: true, requestTimeout: LEGACY_CONCURRENCY_REQUEST_TIMEOUT },
    };
    expect(applyConcurrencyRequestTimeoutMigration(raw)).toBe(true);
    expect((raw.concurrency as Record<string, unknown>).requestTimeout).toBe(0);
  });

  it("does not change custom timeouts", () => {
    const raw: Record<string, unknown> = {
      concurrency: { enabled: true, requestTimeout: 30 },
    };
    expect(applyConcurrencyRequestTimeoutMigration(raw)).toBe(false);
    expect((raw.concurrency as Record<string, unknown>).requestTimeout).toBe(30);
  });

  it("does nothing when concurrency section is missing", () => {
    const raw: Record<string, unknown> = { server: { port: 7575 } };
    expect(applyConcurrencyRequestTimeoutMigration(raw)).toBe(false);
  });
});

describe("prepareConfigUpgrade025", () => {
  it("upgrades version and migrates requestTimeout 60", () => {
    const raw: Record<string, unknown> = {
      configVersion: "0.2.0",
      concurrency: { enabled: true, requestTimeout: 60 },
    };
    const result = prepareConfigUpgrade025(raw, "0.2.0");
    expect(result).toEqual({
      changed: true,
      concurrencyTimeoutMigrated: true,
      stockOfficialRemoved: false,
    });
    expect(raw.configVersion).toBe(CONFIG_VERSION);
    expect((raw.concurrency as Record<string, unknown>).requestTimeout).toBe(0);
  });

  it("bumps configVersion only when requestTimeout is omitted", () => {
    const raw: Record<string, unknown> = {
      configVersion: "0.2.0",
      concurrency: { enabled: true, maxWorkers: 3 },
    };
    const result = prepareConfigUpgrade025(raw, "0.2.0");
    expect(result).toEqual({
      changed: true,
      concurrencyTimeoutMigrated: false,
      stockOfficialRemoved: false,
    });
    expect(raw.configVersion).toBe(CONFIG_VERSION);
    expect((raw.concurrency as Record<string, unknown>).requestTimeout).toBeUndefined();
  });

  it("does nothing when already at 0.3.7", () => {
    const raw: Record<string, unknown> = {
      configVersion: "0.3.7",
      concurrency: { enabled: true, requestTimeout: 60 },
    };
    const result = prepareConfigUpgrade025(raw, "0.3.7");
    expect(result).toEqual({
      changed: false,
      concurrencyTimeoutMigrated: false,
      stockOfficialRemoved: false,
    });
    expect((raw.concurrency as Record<string, unknown>).requestTimeout).toBe(60);
  });
});

describe("isStockOfficialProvider", () => {
  it("accepts the factory passthrough entry", () => {
    expect(isStockOfficialProvider(STOCK_OFFICIAL)).toBe(true);
  });

  it("rejects edited official providers", () => {
    expect(isStockOfficialProvider({ ...STOCK_OFFICIAL, mode: "inject" })).toBe(false);
    expect(isStockOfficialProvider({ ...STOCK_OFFICIAL, apiKey: "sk-test" })).toBe(false);
    expect(isStockOfficialProvider({ ...STOCK_OFFICIAL, name: "Mine" })).toBe(false);
    expect(isStockOfficialProvider({ ...STOCK_OFFICIAL, baseUrl: "https://example.com" })).toBe(
      false
    );
    expect(isStockOfficialProvider({ ...STOCK_OFFICIAL, enabled: false })).toBe(false);
    expect(isStockOfficialProvider({ ...STOCK_OFFICIAL, headers: { custom: "1" } })).toBe(false);
  });
});

describe("removeUnusedStockOfficial", () => {
  it("deletes unused factory official and retargets defaultProvider", () => {
    const raw: Record<string, unknown> = {
      defaultProvider: "official",
      providers: {
        official: { ...STOCK_OFFICIAL },
        glm: { name: "GLM", baseUrl: "https://example.test", mode: "inject" },
      },
    };
    expect(removeUnusedStockOfficial(raw, "glm")).toBe(true);
    expect((raw.providers as Record<string, unknown>).official).toBeUndefined();
    expect(raw.defaultProvider).toBe("glm");
  });

  it("keeps factory official when it is current or current is unrecorded", () => {
    const currentOfficial: Record<string, unknown> = {
      defaultProvider: "official",
      providers: { official: { ...STOCK_OFFICIAL } },
    };
    expect(removeUnusedStockOfficial(currentOfficial, "official")).toBe(false);
    expect((currentOfficial.providers as Record<string, unknown>).official).toEqual(STOCK_OFFICIAL);

    const unrecorded: Record<string, unknown> = {
      defaultProvider: "official",
      providers: { official: { ...STOCK_OFFICIAL } },
    };
    expect(removeUnusedStockOfficial(unrecorded, undefined)).toBe(false);
    expect((unrecorded.providers as Record<string, unknown>).official).toEqual(STOCK_OFFICIAL);
  });

  it("keeps edited official even when another provider is current", () => {
    const raw: Record<string, unknown> = {
      defaultProvider: "official",
      providers: {
        official: { ...STOCK_OFFICIAL, apiKey: "sk-user" },
        glm: { name: "GLM", baseUrl: "https://example.test", mode: "inject" },
      },
    };
    expect(removeUnusedStockOfficial(raw, "glm")).toBe(false);
    expect((raw.providers as Record<string, unknown>).official).toEqual({
      ...STOCK_OFFICIAL,
      apiKey: "sk-user",
    });
    expect(raw.defaultProvider).toBe("official");
  });
});
