import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "js-yaml";
import { ConfigManager } from "@/config";

const STOCK_OFFICIAL = {
  name: "Claude Official",
  baseUrl: "https://api.anthropic.com",
  mode: "passthrough",
  providerType: "anthropic",
  enabled: true,
};

describe("ConfigManager official upgrade", () => {
  let tmpHome: string;
  let originalHome: string | undefined;
  let manager: ConfigManager | undefined;

  beforeEach(() => {
    tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-official-"));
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

  function configDir(): string {
    return path.join(tmpHome, ".ccrelay");
  }

  function configPath(): string {
    return path.join(configDir(), "config.yaml");
  }

  function writeConfig(raw: Record<string, unknown>): void {
    fs.mkdirSync(configDir(), { recursive: true });
    fs.writeFileSync(configPath(), yaml.dump(raw), "utf-8");
  }

  function writeState(currentProvider: string): void {
    fs.mkdirSync(configDir(), { recursive: true });
    fs.writeFileSync(
      path.join(configDir(), "state.json"),
      `${JSON.stringify({ currentProvider }, null, 2)}\n`,
      "utf-8"
    );
  }

  function readDiskConfig(): Record<string, unknown> {
    return yaml.load(fs.readFileSync(configPath(), "utf-8")) as Record<string, unknown>;
  }

  it("creates a new install with no providers and no official fallback", () => {
    manager = new ConfigManager();
    expect(manager.providers).toEqual({});
    expect(manager.getProvider("official")).toBeUndefined();
    expect(manager.defaultProvider).toBe("");
    const disk = readDiskConfig();
    expect(disk.providers ?? {}).toEqual({});
    expect(disk.configVersion).toBe("0.3.7");
  });

  it("deletes unused factory official and retargets defaultProvider", () => {
    writeConfig({
      configVersion: "0.2.5",
      defaultProvider: "official",
      providers: {
        official: { ...STOCK_OFFICIAL },
        glm: {
          name: "GLM",
          baseUrl: "https://example.test",
          mode: "inject",
          apiKey: "sk-up",
        },
      },
    });
    writeState("glm");
    manager = new ConfigManager();
    expect(manager.getProvider("official")).toBeUndefined();
    expect(manager.getProvider("glm")?.id).toBe("glm");
    expect(manager.defaultProvider).toBe("glm");
    const disk = readDiskConfig();
    expect((disk.providers as Record<string, unknown>).official).toBeUndefined();
    expect(disk.defaultProvider).toBe("glm");
    expect(disk.configVersion).toBe("0.3.7");
  });

  it("keeps factory official when it is current or current is unrecorded", () => {
    writeConfig({
      configVersion: "0.2.5",
      defaultProvider: "official",
      providers: {
        official: { ...STOCK_OFFICIAL },
        glm: {
          name: "GLM",
          baseUrl: "https://example.test",
          mode: "inject",
        },
      },
    });
    writeState("official");
    manager = new ConfigManager();
    expect(manager.getProvider("official")?.name).toBe("Claude Official");
    manager.dispose();

    writeConfig({
      configVersion: "0.2.5",
      defaultProvider: "official",
      providers: {
        official: { ...STOCK_OFFICIAL },
        glm: {
          name: "GLM",
          baseUrl: "https://example.test",
          mode: "inject",
        },
      },
    });
    fs.rmSync(path.join(configDir(), "state.json"), { force: true });
    manager = new ConfigManager();
    expect(manager.getProvider("official")?.name).toBe("Claude Official");
  });

  it("keeps edited official even when another provider is current", () => {
    writeConfig({
      configVersion: "0.2.5",
      defaultProvider: "official",
      providers: {
        official: { ...STOCK_OFFICIAL, mode: "inject", apiKey: "sk-user" },
        glm: {
          name: "GLM",
          baseUrl: "https://example.test",
          mode: "inject",
        },
      },
    });
    writeState("glm");
    manager = new ConfigManager();
    expect(manager.getProvider("official")?.mode).toBe("inject");
    expect(manager.getProvider("official")?.apiKey).toBe("sk-user");
  });

  it("can disable, rename, and delete a kept official provider", () => {
    writeConfig({
      configVersion: "0.3.7",
      defaultProvider: "official",
      providers: {
        official: { ...STOCK_OFFICIAL, mode: "inject", apiKey: "sk-user" },
      },
    });
    writeState("official");
    manager = new ConfigManager();
    expect(
      manager.addProvider("official", {
        name: "Claude Official",
        baseUrl: "https://api.anthropic.com",
        mode: "inject",
        apiKey: "sk-user",
        enabled: false,
      })
    ).toBe(true);
    expect(manager.getProvider("official")?.enabled).toBe(false);

    expect(manager.renameProvider("official", "claude")).toBe(true);
    expect(manager.getProvider("official")).toBeUndefined();
    expect(manager.getProvider("claude")?.name).toBe("Claude Official");

    expect(manager.renameProvider("claude", "official")).toBe(true);
    expect(manager.deleteProvider("official")).toBe(true);
    expect(manager.getProvider("official")).toBeUndefined();
    expect(manager.providers).toEqual({});
  });
});
