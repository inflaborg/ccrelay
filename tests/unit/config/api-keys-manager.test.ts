import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "js-yaml";
import { ConfigManager } from "@/config";

describe("ConfigManager API keys", () => {
  let tmpHome: string;
  let originalHome: string | undefined;
  let manager: ConfigManager | undefined;

  beforeEach(() => {
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-apikeys-"));
    originalHome = process.env.HOME;
    process.env.HOME = tmpHome;
  });

  afterEach(() => {
    manager?.dispose();
    manager = undefined;
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    fs.rmSync(tmpHome, { recursive: true, force: true });
  });

  function configPath(): string {
    return path.join(tmpHome, ".ccrelay", "config.yaml");
  }

  function writeConfig(raw: Record<string, unknown>): void {
    fs.mkdirSync(path.join(tmpHome, ".ccrelay"), { recursive: true });
    fs.writeFileSync(configPath(), yaml.dump(raw), "utf-8");
  }

  it("keeps auth enabled when the rest of the file fails schema validation", () => {
    writeConfig({
      providers: "broken",
      apiKeys: {
        enabled: true,
        keys: [
          {
            id: "key_keep",
            name: "laptop",
            key: "sk-ccrelay-keep-me",
            enabled: true,
            allowAllProviders: true,
          },
        ],
      },
    });
    manager = new ConfigManager();
    expect(manager.apiKeysConfig.enabled).toBe(true);
    expect(manager.apiKeysConfig.keys[0]?.id).toBe("key_keep");
  });

  it("creates, updates, and deletes keys and omits apiKeys from the config API", () => {
    manager = new ConfigManager();
    const created = manager.createApiKey({
      name: "laptop",
      allowAllProviders: false,
      providers: ["official"],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.record.key.startsWith("sk-ccrelay-")).toBe(true);
    expect(manager.getConfigRawForApi().apiKeys).toBeUndefined();

    const updated = manager.updateApiKey(created.record.id, { name: "desk", enabled: false });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.record.name).toBe("desk");
      expect(updated.record.enabled).toBe(false);
    }

    expect(manager.deleteApiKey(created.record.id).ok).toBe(true);
    expect(manager.apiKeysConfig.keys).toEqual([]);
  });

  it("rewrites allow lists on provider rename and delete", () => {
    writeConfig({
      configVersion: "0.2.5",
      defaultProvider: "glm",
      providers: {
        official: {
          name: "Official",
          baseUrl: "https://api.anthropic.com",
          mode: "passthrough",
        },
        glm: {
          name: "GLM",
          baseUrl: "https://example.test",
          mode: "inject",
          apiKey: "sk-up",
        },
      },
      apiKeys: {
        enabled: true,
        keys: [
          {
            id: "key_1",
            name: "limited",
            key: "sk-ccrelay-limited",
            enabled: true,
            allowAllProviders: false,
            providers: ["glm", "official"],
          },
        ],
      },
    });
    manager = new ConfigManager();
    expect(manager.renameProvider("glm", "zhipu")).toBe(true);
    expect(manager.apiKeysConfig.keys[0]?.providers).toEqual(["zhipu", "official"]);

    expect(manager.deleteProvider("zhipu")).toBe(true);
    expect(manager.apiKeysConfig.keys[0]?.providers).toEqual(["official"]);
    expect(manager.apiKeysConfig.keys[0]?.allowAllProviders).toBe(false);
  });
});
