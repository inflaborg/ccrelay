import { describe, expect, it } from "vitest";
import { API_KEY_PREFIX, buildApiKeysConfig, maskApiKeyValue } from "@/config/builders/api-keys";
import { FileConfigSchema } from "@/types";

describe("buildApiKeysConfig", () => {
  it("defaults to disabled with no keys", () => {
    expect(buildApiKeysConfig(undefined)).toEqual({ enabled: false, keys: [] });
    expect(buildApiKeysConfig(null)).toEqual({ enabled: false, keys: [] });
  });

  it("keeps enabled true when every key entry is invalid", () => {
    const cfg = buildApiKeysConfig({
      enabled: true,
      keys: [{ name: "broken" }, "nope", null],
    });
    expect(cfg.enabled).toBe(true);
    expect(cfg.keys).toEqual([]);
  });

  it("skips bad entries and keeps valid ones", () => {
    const cfg = buildApiKeysConfig({
      enabled: true,
      keys: [
        { id: "key_ok", name: "laptop", key: `${API_KEY_PREFIX}abc`, allowAllProviders: true },
        { id: "key_ok", name: "dup-id", key: `${API_KEY_PREFIX}zzz` },
        { id: "key_2", name: "Laptop", key: `${API_KEY_PREFIX}other` },
        { id: "key_3", name: "phone", key: "" },
      ],
    });
    expect(cfg.keys).toHaveLength(1);
    expect(cfg.keys[0]?.id).toBe("key_ok");
    expect(cfg.keys[0]?.allowAllProviders).toBe(true);
    expect(cfg.keys[0]?.providers).toEqual([]);
  });

  it("treats a missing allowAllProviders flag as a restricted empty list", () => {
    const cfg = buildApiKeysConfig({
      enabled: true,
      keys: [{ id: "key_1", name: "limited", key: `${API_KEY_PREFIX}lim` }],
    });
    expect(cfg.keys[0]?.allowAllProviders).toBe(false);
    expect(cfg.keys[0]?.providers).toEqual([]);
  });

  it("does not fail the file schema when apiKeys is malformed", () => {
    const result = FileConfigSchema.safeParse({
      apiKeys: "not-an-object",
    });
    expect(result.success).toBe(true);
  });
});

describe("maskApiKeyValue", () => {
  it("masks short values fully and long values with a prefix and suffix", () => {
    expect(maskApiKeyValue("short")).toBe("********");
    expect(maskApiKeyValue("sk-ccrelay-abcdefghijklmnop")).toBe("sk-ccrelay-a***mnop");
  });
});
