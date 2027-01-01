import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { dump } from "js-yaml";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ConfigManager } from "@/config";
import { Router } from "@/server/router";
import { activeModelProfile, loadModelProfiles } from "@/config/modelProfiles";

const provider = {
  name: "Example",
  mode: "inject" as const,
  baseUrl: "https://example.org/v1",
  providerType: "openai" as const,
};
let home: string;
let file: string;
let manager: ConfigManager;
function init(options: Record<string, unknown> = {}) {
  fs.writeFileSync(
    file,
    dump({
      configVersion: "0.3.7",
      defaultProvider: "a",
      providers: { a: provider, b: provider },
      ...options,
    })
  );
  manager = new ConfigManager();
  return manager;
}
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-safety-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  expect(os.homedir()).toBe(home);
  fs.mkdirSync(path.join(home, ".ccrelay"));
  file = path.join(home, ".ccrelay", "config.yaml");
});
afterEach(() => {
  manager?.dispose();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});
describe("configuration round trips", () => {
  it.each(["enabled", "store_bodies", "storeBodies"])(
    "preserves logging.%s false on upgrade and reload",
    key => {
      const m = init({ logging: { [key]: false } });
      expect(m.enableLogStorage).toBe(false);
      m.reload();
      expect(m.enableLogStorage).toBe(false);
    }
  );
  it("rejects a bad patch before writing; restores hot reload after correcting invalid YAML", () => {
    const m = init();
    const before = fs.readFileSync(file, "utf8");
    const rejected = m.updateConfigSection("concurrency", { maxWorkers: 0 });
    expect(rejected.ok).toBe(false);
    expect(rejected.error).toContain("concurrency.maxWorkers");
    expect(fs.readFileSync(file, "utf8")).toBe(before);
    fs.writeFileSync(file, "providers: [");
    m.reload();
    expect(m.configError).toBeTruthy();
    expect(m.getProvider("a")).toBeDefined();
    expect(fs.readFileSync(file, "utf8")).toBe("providers: [");
    fs.writeFileSync(file, before);
    m.reload();
    expect(m.configError).toBeUndefined();
  });
  it("honors deleting one built-in rule through the editor", () => {
    const m = init();
    expect(m.forwardRules.some(r => r.path === "/v1/responses")).toBe(true);
    expect(
      m.updateConfigSection("routing", {
        forward: m.forwardRules.filter(r => r.path !== "/v1/responses"),
      })
    ).toMatchObject({ ok: true });
    expect(m.forwardRules.some(r => r.path === "/v1/responses")).toBe(false);
    expect(m.blockRules.length).toBeGreaterThan(0);
  });
  it("keeps unedited YAML fields and migrates rules and model settings with the ID", () => {
    const m = init({
      providers: {
        a: {
          ...provider,
          apiKey: "${EXAMPLE_KEY}",
          headers: { example: "keep" },
          authHeader: "x-api-key",
          vlModelMap: [{ pattern: "*", model: "vision" }],
        },
      },
      routing: {
        block: [{ path: "/custom", code: 200, response: "", condition: { providers: ["a"] } }],
      },
      smartRouting: {
        exclude: ["a:old"],
        modelRules: [{ pattern: "x", model: "y", provider: "a" }],
      },
    });
    const model = { providerId: "a", modelId: "example" };
    loadModelProfiles([model], undefined, {
      ...model,
      scope: "codex",
      values: { contextWindow: 765432 },
    });
    expect(m.addProvider("a", { ...provider, name: "New" })).toBe(true);
    expect(m.getProvider("a")).toMatchObject({
      name: "New",
      headers: { example: "keep" },
      authHeader: "x-api-key",
      vlModelMap: [{ pattern: "*", model: "vision" }],
    });
    expect(fs.readFileSync(file, "utf8")).toContain("${EXAMPLE_KEY}");
    expect(m.renameProvider("a", "next", { ...provider, name: "Renamed" })).toBe(true);
    expect(m.getProvider("next")?.name).toBe("Renamed");
    expect(m.blockRules[0].condition?.providers).toEqual(["next"]);
    expect(m.smartRoutingConfig?.modelRules?.[0].provider).toBe("next");
    expect(m.smartRoutingConfig?.exclude).toEqual(["next:old"]);
    expect(activeModelProfile({ ...model, providerId: "next" })?.codex.contextWindow).toBe(765432);
  });
  it("cannot select a disabled provider, including by a pinned rule or default fallback", async () => {
    const m = init({
      providers: { a: { ...provider, enabled: false }, b: provider },
      routing: { forward: [{ provider: "a", path: "/pinned" }] },
    });
    const r = new Router(m);
    expect(r.getCurrentProviderId()).toBe("b");
    expect(await r.switchProvider("a")).toBe(false);
    expect(r.resolve("/pinned").type).toBe("not_found");
    expect(r.resolve("/v1/messages")).toMatchObject({ type: "forward", provider: { id: "b" } });
    m.addProvider("b", { ...provider, enabled: false });
    expect(r.resolve("/v1/messages").type).toBe("not_found");
  });
  it.each(["providers: [", "providers: broken\n"])(
    "does not backfill or migrate an invalid file on startup: %s",
    broken => {
      fs.writeFileSync(file, broken);
      manager = new ConfigManager();
      expect(manager.configError).toBeTruthy();
      expect(fs.readFileSync(file, "utf8")).toBe(broken);
      fs.writeFileSync(file, dump({ providers: { a: provider } }));
      manager.reload();
      expect(manager.configError).toBeUndefined();
      expect(manager.getProvider("a")).toBeDefined();
    }
  );
  it("preserves raw placeholders and other effective routing rules on a partial edit", () => {
    vi.stubEnv("ROUTE_ID", "a");
    const m = init({ routing: { forward: [{ path: "/mine", provider: "${ROUTE_ID}" }] } });
    const routing = m.getConfigRawForApi().routing as { forward: unknown[] };
    expect(routing.forward).toContainEqual({ path: "/mine", provider: "${ROUTE_ID}" });
    const before = m.forwardRules;
    expect(before.length).toBeGreaterThan(1);
    expect(m.updateConfigSection("routing", { block: [] }).ok).toBe(true);
    expect(m.forwardRules).toEqual(before);
    expect(fs.readFileSync(file, "utf8")).toContain("${ROUTE_ID}");
  });
});

it("keeps experiments off by default, validates switches and preserves other experiments", () => {
  const m = init({ experiments: { futureFeature: true } });
  expect(m.configValue.experiments?.museAgent).not.toBe(true);
  expect(m.updateConfigSection("experiments", { museAgent: "on" }).ok).toBe(false);
  expect(m.updateConfigSection("experiments", { museAgent: true }).ok).toBe(true);
  m.reload();
  expect(m.configValue.experiments?.museAgent).toBe(true);
  expect(m.getConfigRawForApi().experiments).toEqual({ museAgent: true, futureFeature: true });
  expect(m.updateConfigSection("experiments", { museAgent: false }).ok).toBe(true);
  expect(m.configValue.experiments?.museAgent).toBe(false);
});
