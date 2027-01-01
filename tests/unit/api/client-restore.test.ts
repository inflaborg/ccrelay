import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  handleApplyClientConfig,
  clientRestoreOptions,
  CCRELAY_CLIENT_KEY_PLACEHOLDER,
  setServer,
  claudeDesktopDir,
  parseTomlLite,
} from "@/api/clientConfig";
import { hasClientChanges, saveClientFile, trackedFields } from "@/api/clientChanges";
import { MockIncomingMessage, MockServerResponse } from "../../helpers/mock-http";

let home: string;
function put(file: string, raw: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof raw === "string" ? raw : JSON.stringify(raw));
}
function read(file: string) {
  return fs.readFileSync(file, "utf8");
}
function json(file: string) {
  return JSON.parse(read(file)) as Record<string, unknown>;
}
async function apply(target: string, data: Record<string, unknown> = {}) {
  const req = new MockIncomingMessage("/client-config/apply", "POST");
  const res = new MockServerResponse();
  const done = handleApplyClientConfig(
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse
  );
  req.receiveData(JSON.stringify({ target, overwrite: true, ...data }));
  req.endData();
  await done;
  return res;
}
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-restore-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  expect(os.homedir()).toBe(home);
  setServer({
    getConfig: () => ({
      port: 7575,
      apiKeysConfig: { enabled: false, keys: [] },
      setClaudeDesktopApiKeyId: vi.fn(),
    }),
    getRouter: () => ({ getCurrentProvider: () => undefined }),
    getModelCatalog: () => ({ isEnabled: () => false }),
  } as never);
});
afterEach(() => {
  setServer(null);
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

describe("restore only CCRelay's changes", () => {
  it("restores the first TOML values after reapply and a model patch, not profiles, comments or added fields", async () => {
    const file = path.join(home, ".codex/config.toml");
    const profile = `[profiles.work] # personal\nmodel = "keep"\nmodel_catalog_json = "local.json"\nnotes = '''\nmodel = "not a key"\n'''\n`;
    put(file, `model = 'before' # note\nmodel_provider = "other"\n${profile}`);
    expect((await apply("codex", { model: "one" })).statusCode).toBe(200);
    expect((await apply("codex", { model: "two" })).statusCode).toBe(200);
    expect((await apply("codex", { patchCodexModelOnly: true, model: "three" })).statusCode).toBe(
      200
    );
    expect(read(file)).toContain('model = "three"');
    fs.appendFileSync(file, 'wire_api = "responses"\n[profiles.added]\nmodel = "new"\n');
    expect((await apply("codex", { restore: true })).statusCode).toBe(200);
    const result = read(file);
    expect(result).toContain("model = 'before' # note");
    expect(result).toContain(profile);
    expect(result).toContain('model_provider = "other"');
    expect(result).toContain('model = "new"');
    expect(result).not.toContain("base_url =");
    expect(parseTomlLite(result).sections["model_providers.ccrelay"].wire_api).toBe("responses");
    expect(hasClientChanges("codex")).toBe(false);
  });
  it("respects manual changes, deleted values, and pre-existing provider fields", async () => {
    const file = path.join(home, ".codex/config.toml");
    put(
      file,
      'model = "before"\n[model_providers."ccrelay"] # mine\nname = "own"\nbase_url = "original"\n'
    );
    await apply("codex", { model: "after" });
    put(
      file,
      read(file)
        .replace('model = "after"', 'model = "manual"')
        .replace(/^base_url = .*$/m, "")
    );
    const res = await apply("codex", { restore: true });
    expect(JSON.parse(res.body)).toMatchObject({ skipped: 2 });
    expect(read(file)).toContain('model = "manual"');
    expect(read(file)).toContain('name = "own"');
    expect(read(file)).not.toContain("base_url");
  });
  it("preserves subsequent JSON additions, deletions and same-field edits, including updates between applies", async () => {
    const file = path.join(home, ".claude/settings.json");
    put(file, {
      env: { ["API_TIMEOUT_MS"]: "30", ["ANTHROPIC_BASE_URL"]: "original" },
      theme: "before",
    });
    await apply("claudeCode");
    const first = json(file);
    const env = first.env as Record<string, unknown>;
    env.API_TIMEOUT_MS = "55";
    put(file, first);
    await apply("claudeCode");
    const second = json(file);
    const edited = second.env as Record<string, unknown>;
    delete edited.ANTHROPIC_BASE_URL;
    edited.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = 0;
    edited.extra = true;
    put(file, { ...second, theme: "after", custom: { feature: 1 } });
    const result = await apply("claudeCode", { restore: true });
    expect(result.statusCode).toBe(200);
    expect(json(file)).toEqual({
      theme: "after",
      custom: { feature: 1 },
      env: {
        ["API_TIMEOUT_MS"]: "55",
        ["CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"]: 0,
        extra: true,
      },
    });
    expect((await apply("claudeCode", { restore: true })).statusCode).toBe(409);
  });
  it("leaves untracked, missing and invalid files untouched", async () => {
    const file = path.join(home, ".claude/settings.json");
    put(file, "{invalid");
    expect((await apply("claudeCode")).statusCode).not.toBe(200);
    expect(read(file)).toBe("{invalid");
    put(file, {});
    await apply("claudeCode");
    put(file, "{broken");
    expect((await apply("claudeCode", { restore: true })).statusCode).not.toBe(200);
    expect(hasClientChanges("claudeCode")).toBe(true);
    fs.unlinkSync(file);
    await apply("claudeCode", { restore: true });
    expect(fs.existsSync(file)).toBe(false);
    const toml = path.join(home, ".codex/config.toml");
    put(toml, 'model="my-model"\n');
    expect((await apply("codex", { restore: true })).statusCode).toBe(409);
    expect(read(toml)).toBe('model="my-model"\n');
  });
  it("preserves user numeric literals and fields added to a newly created env section", async () => {
    const file = path.join(home, ".claude/settings.json");
    put(file, '{"id":9223372036854775807}');
    expect((await apply("claudeCode")).statusCode).toBe(200);
    expect(read(file)).toContain("9223372036854775807");
    put(file, read(file).replace(/"env"\s*:\s*\{/, '"env":{"newField":9007199254740993,'));
    expect((await apply("claudeCode", { restore: true })).statusCode).toBe(200);
    expect(read(file)).toContain("9007199254740993");
    expect(read(file)).toContain("9223372036854775807");
    expect(read(file)).not.toContain("ANTHROPIC_BASE_URL");
  });
  it("removes only newly assigned keys from a new Codex file and keeps newly added profiles", async () => {
    const file = path.join(home, ".codex/config.toml");
    await apply("codex", { model: "test" });
    fs.appendFileSync(file, '\n[profiles.after]\nmodel = "other"\n');
    expect((await apply("codex", { restore: true })).statusCode).toBe(200);
    expect(read(file).trim()).toBe('[profiles.after]\nmodel = "other"');
  });
  it.skipIf(process.platform !== "darwin" && process.platform !== "win32")(
    "preserves other Desktop entries, their files and edited nested preferences",
    async () => {
      const root = claudeDesktopDir()!;
      expect(root.startsWith(home)).toBe(true);
      const meta = path.join(root, "configLibrary/_meta.json");
      const dev = path.join(root, "developer_settings.json");
      const other = path.join(root, "configLibrary/personal.json");
      const personal = { id: "personal", name: "Personal" };
      put(meta, { appliedId: "personal", entries: [personal] });
      put(other, { mySetting: 42 });
      put(dev, { allowDevTools: false, other: 1 });
      expect((await apply("claudeDesktop")).statusCode).toBe(200);
      const current = json(meta);
      expect(current.appliedId).not.toBe("personal");
      const profile = path.join(root, `configLibrary/${String(current.appliedId)}.json`);
      put(profile, {
        ...json(profile),
        inferenceCustomHeaders: {
          ...(json(profile).inferenceCustomHeaders as object),
          extra: "added",
        },
      });
      const added = { id: "later", name: "Later" };
      put(meta, { ...current, entries: [added, ...(current.entries as object[])] });
      put(dev, { ...json(dev), later: true });
      expect((await apply("claudeDesktop", { restore: true })).statusCode).toBe(200);
      expect(json(meta)).toEqual({
        appliedId: "personal",
        entries: [added, ...(current.entries as object[])],
      });
      expect(json(other)).toEqual({ mySetting: 42 });
      expect(json(dev)).toEqual({ allowDevTools: false, other: 1, later: true });
      expect(json(profile)).toEqual({ inferenceCustomHeaders: { extra: "added" } });
    }
  );
  it("archives the original privately but previews field names only", async () => {
    const file = path.join(home, ".claude/settings.json");
    const source = '{"env":{"ANTHROPIC_AUTH_TOKEN":"previous-value"},"extra":1}\n';
    put(file, source);
    expect((await apply("claudeCode")).statusCode).toBe(200);
    const dir = path.join(home, ".ccrelay/backups/clients/claudeCode");
    const active = path.join(dir, "active.json");
    const fields = trackedFields("claudeCode");
    expect(fields).toContain("settings.json · env.ANTHROPIC_AUTH_TOKEN");
    expect(fields.join()).not.toMatch(/previous-value|extra/);
    expect(json(active).files).toMatchObject([{ name: "settings.json", original: source }]);
    if (process.platform !== "win32") {
      expect(fs.statSync(active).mode & 0o777).toBe(0o600);
    }
    expect((await apply("claudeCode", { restore: true })).statusCode).toBe(200);
    expect(fs.existsSync(active)).toBe(false);
    expect(fs.readdirSync(dir)).toHaveLength(1);
    expect(json(file)).toEqual(JSON.parse(source));
  });
  it("rejects stale writes and refuses to guess when the change record is corrupt", async () => {
    const file = path.join(home, ".codex/config.toml");
    put(file, 'model = "elsewhere"');
    expect(() => saveClientFile("codex", file, 'model = "next"', 'model = "old"')).toThrow(
      /changed/
    );
    expect(hasClientChanges("codex")).toBe(false);
    expect(read(file)).toBe('model = "elsewhere"');
    await apply("codex", { model: "new" });
    const current = read(file);
    put(path.join(home, ".ccrelay/backups/clients/codex/active.json"), "{broken");
    expect((await apply("codex", { restore: true })).statusCode).not.toBe(200);
    expect(read(file)).toBe(current);
  });
  it.skipIf(process.platform !== "darwin" && process.platform !== "win32")(
    "deletes only an unedited, newly created Desktop profile, preserving other list items",
    async () => {
      const root = claudeDesktopDir()!;
      expect(root.startsWith(home)).toBe(true);
      const meta = path.join(root, "configLibrary/_meta.json");
      const personal = { id: "personal", name: "Personal" };
      put(meta, { entries: [personal], appliedId: "personal" });
      expect((await apply("claudeDesktop")).statusCode).toBe(200);
      const current = json(meta);
      const profile = path.join(root, `configLibrary/${String(current.appliedId)}.json`);
      const next = { id: "next", name: "Next" };
      put(meta, { appliedId: "next", entries: [...(current.entries as object[]), next] });
      expect((await apply("claudeDesktop", { restore: true })).statusCode).toBe(200);
      expect(json(meta)).toEqual({ appliedId: "next", entries: [personal, next] });
      expect(fs.existsSync(profile)).toBe(false);
    }
  );
  it("never restores a whole env object from an invalid change record", async () => {
    const file = path.join(home, ".claude/settings.json");
    const current = { env: { userSetting: "later" } };
    put(file, current);
    put(path.join(home, ".ccrelay/backups/clients/claudeCode/active.json"), {
      version: 1,
      files: [
        { name: "settings.json", original: "{}", changes: [{ keys: ["env"], after: current.env }] },
      ],
    });
    expect((await apply("claudeCode", { restore: true })).statusCode).not.toBe(200);
    expect(json(file)).toEqual(current);
  });
  it("reverses only tracked model edits, including deletions made by CCRelay", async () => {
    const file = path.join(home, ".claude/settings.json");
    const original = {
      ["ANTHROPIC_DEFAULT_OPUS_MODEL"]: "mine",
      ["ANTHROPIC_DEFAULT_SONNET_MODEL"]: "old",
    };
    put(file, { env: original });
    expect(
      (
        await apply("claudeCode", {
          patchClaudeModelsOnly: true,
          claudeDefaultModels: { opus: "", sonnet: "" },
        })
      ).statusCode
    ).toBe(200);
    expect(json(file)).toEqual({ env: {} });
    put(file, { env: { ["ANTHROPIC_DEFAULT_SONNET_MODEL"]: "new", added: true } });
    expect((await apply("claudeCode", { restore: true })).statusCode).toBe(200);
    expect(json(file)).toEqual({
      env: { ...original, ["ANTHROPIC_DEFAULT_SONNET_MODEL"]: "new", added: true },
    });
  });
});

describe("explicit switch to official models", () => {
  const official = { restore: true, restoreMode: "official" };
  it("offers official defaults without fabricating a pre-connection Codex backup", async () => {
    const file = path.join(home, ".codex/config.toml");
    const other = `[model_providers.ccrelay]\nname="CCRelay"\nwire_api="responses"\n[profiles.work]\nmodel_provider="ccrelay"\nmodel="custom"\n`;
    const original = `model_provider='ccrelay' # connection\nmodel="third-party"\nmodel_catalog_json="ccrelay-model-catalog.json"\napproval_policy="on-request"\n${other}`;
    put(file, original);
    const catalog = path.join(home, ".codex/ccrelay-model-catalog.json");
    put(catalog, { userAddition: true });
    expect(clientRestoreOptions("codex", 7575)).toEqual({
      backup: "missing",
      officialFields: [
        "config.toml · model_provider",
        "config.toml · model",
        "config.toml · model_catalog_json",
      ],
    });
    expect((await apply("codex", { restore: true, restoreMode: "backup" })).statusCode).toBe(409);
    expect(read(file)).toBe(original);
    expect((await apply("codex", official)).statusCode).toBe(200);
    expect(parseTomlLite(read(file)).top).toEqual({ ["approval_policy"]: "on-request" });
    expect(read(file)).toContain(other);
    expect(read(file)).toContain("# connection");
    expect(json(catalog)).toEqual({ userAddition: true });
    expect(clientRestoreOptions("codex", 7575)).toEqual({ backup: "missing", officialFields: [] });
    const dir = path.join(home, ".ccrelay/backups/clients/codex");
    const [name] = fs.readdirSync(dir);
    expect(json(path.join(dir, name)).original).toBe(original);
    expect(hasClientChanges("codex")).toBe(false);
    expect((await apply("codex", official)).statusCode).toBe(409);
  });
  it("distinguishes a snapshot taken after CCRelay was already active from a genuine backup", async () => {
    const file = path.join(home, ".codex/config.toml");
    put(file, 'model_provider="ccrelay"\nmodel="old-relay-model"\n');
    expect((await apply("codex", { model: "new" })).statusCode).toBe(200);
    expect(clientRestoreOptions("codex", 7575).backup).toBe("relay");
    expect((await apply("codex", official)).statusCode).toBe(200);
    expect(clientRestoreOptions("codex", 7575).backup).toBe("missing");
    expect(parseTomlLite(read(file)).top.model_provider).toBeUndefined();
  });
  it("can still restore an earlier custom provider after switching to official defaults", async () => {
    const file = path.join(home, ".codex/config.toml");
    const original =
      'model_provider="custom"\nmodel="my-model"\nmodel_catalog_json="personal.json"\n';
    put(file, original);
    await apply("codex", { model: "relay" });
    expect(clientRestoreOptions("codex", 7575).backup).toBe("original");
    expect((await apply("codex", official)).statusCode).toBe(200);
    expect(parseTomlLite(read(file)).top).toEqual({});
    fs.appendFileSync(file, '\n[profiles.later]\nmodel="keep"\n');
    expect((await apply("codex", { restore: true, restoreMode: "backup" })).statusCode).toBe(200);
    expect(parseTomlLite(read(file)).top).toEqual(parseTomlLite(original).top);
    expect(parseTomlLite(read(file)).sections["profiles.later"].model).toBe("keep");
  });
  it("does not touch another provider, even if there is a dormant CCRelay table", async () => {
    const file = path.join(home, ".codex/config.toml");
    const raw = 'model_provider="other"\nmodel="mine"\n[model_providers.ccrelay]\nname="CCRelay"\n';
    put(file, raw);
    expect((await apply("codex", official)).statusCode).toBe(409);
    expect((await apply("codex", { restoreMode: "official" })).statusCode).toBe(400);
    expect(read(file)).toBe(raw);
    const claude = path.join(home, ".claude/settings.json");
    const custom = {
      env: {
        ["ANTHROPIC_BASE_URL"]: "https://other.example/anthropic",
        ["ANTHROPIC_AUTH_TOKEN"]: "keep",
      },
    };
    put(claude, custom);
    expect((await apply("claudeCode", official)).statusCode).toBe(409);
    expect(json(claude)).toEqual(custom);
  });
  it("resets legacy Claude Code endpoints and model overrides but preserves other settings", async () => {
    const file = path.join(home, ".claude/settings.json");
    const keep = { ["API_TIMEOUT_MS"]: "75", ["OTHER"]: "later" };
    put(file, {
      theme: "dark",
      env: {
        ...keep,
        ["ANTHROPIC_BASE_URL"]: "http://127.0.0.1:7777/anthropic",
        ["ANTHROPIC_AUTH_TOKEN"]: CCRELAY_CLIENT_KEY_PLACEHOLDER,
        ["ANTHROPIC_DEFAULT_OPUS_MODEL"]: "third-party",
      },
    });
    expect(clientRestoreOptions("claudeCode", 7575).officialFields).toHaveLength(3);
    expect((await apply("claudeCode", official)).statusCode).toBe(200);
    expect(json(file)).toEqual({ theme: "dark", env: keep });
    expect(hasClientChanges("claudeCode")).toBe(false);
  });
  it("retains a genuine Claude Code backup and skips post-switch edits", async () => {
    const file = path.join(home, ".claude/settings.json");
    put(file, {
      env: { ["ANTHROPIC_BASE_URL"]: "https://old.example", ["ANTHROPIC_AUTH_TOKEN"]: "old" },
    });
    await apply("claudeCode");
    expect((await apply("claudeCode", official)).statusCode).toBe(200);
    put(file, {
      env: { ...(json(file).env as object), ["ANTHROPIC_AUTH_TOKEN"]: "manual", added: true },
    });
    expect((await apply("claudeCode", { restore: true })).statusCode).toBe(200);
    expect(json(file)).toEqual({
      env: {
        ["ANTHROPIC_BASE_URL"]: "https://old.example",
        ["ANTHROPIC_AUTH_TOKEN"]: "manual",
        added: true,
      },
    });
  });
  it.skipIf(process.platform !== "darwin" && process.platform !== "win32")(
    "switches only Desktop's deployment mode without clearing profiles",
    async () => {
      const root = claudeDesktopDir()!;
      expect(root.startsWith(home)).toBe(true);
      const config = path.join(root, "claude_desktop_config.json");
      const meta = path.join(root, "configLibrary/_meta.json");
      const profile = path.join(root, "configLibrary/legacy.json");
      const dev = path.join(root, "developer_settings.json");
      put(config, { deploymentMode: "3p", later: true });
      put(meta, {
        appliedId: "legacy",
        entries: [
          { id: "legacy", name: "CCRelay" },
          { id: "later", name: "Other" },
        ],
      });
      put(profile, { inferenceGatewayBaseUrl: "http://localhost:7575/anthropic", keep: true });
      put(dev, { custom: true });
      const before = [meta, profile, dev].map(read);
      expect(clientRestoreOptions("claudeDesktop", 7575).backup).toBe("missing");
      expect((await apply("claudeDesktop", official)).statusCode).toBe(200);
      expect(json(config)).toEqual({ deploymentMode: "1p", later: true });
      expect([meta, profile, dev].map(read)).toEqual(before);
      expect(clientRestoreOptions("claudeDesktop", 7575).officialFields).toEqual([]);
    }
  );
});
