import { describe, expect, it } from "vitest";
import { CONFIG_VERSION, getDefaultConfig } from "@/config/defaults";

describe("getDefaultConfig", () => {
  it("starts at 0.3.7 with no built-in official provider", () => {
    const defaults = getDefaultConfig();
    expect(CONFIG_VERSION).toBe("0.3.7");
    expect(defaults.configVersion).toBe("0.3.7");
    expect(defaults.providers ?? {}).toEqual({});
    expect(defaults.defaultProvider ?? "").toBe("");
  });
});
