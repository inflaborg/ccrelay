import { mergeMuseFrame, museFrame, type MuseView } from "@/shared/muse";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleMuse } from "@/api/muse";
import type { ProxyServer } from "@/server/handler";
import { MuseManager } from "@/agent/muse/manager";
import { MuseToolNames, resolveMuseModel } from "@/agent/muse/bridge";
import { history, observeThread, saveThread, readThread, deleteThread } from "@/agent/muse/history";
import {
  installResources,
  museRoot,
  resourceStatus,
  threadsDir,
  verify,
} from "@/agent/muse/resources";
import type { LocalThread } from "@/agent/muse/host";
import { MockIncomingMessage, MockServerResponse } from "../../helpers/mock-http";
let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-muse-test-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  expect(os.homedir()).toBe(home);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});
const thread = (): LocalThread => ({
  id: randomUUID(),
  title: "Conversation",
  model: "demo",
  provider: "active",
  calls: 0,
  updated: 2,
  messages: [],
});
function put(file: string, body = "test") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}
function setup(enabled: boolean) {
  const server = {
    getRole: () => "leader",
    getConfig: () => ({ configValue: { experiments: { museAgent: enabled } } }),
  } as unknown as ProxyServer;
  const muse = new MuseManager(server);
  Object.assign(server, { muse });
  return { server, muse };
}
async function post(server: ProxyServer, data: unknown) {
  const req = new MockIncomingMessage("/ccrelay/api/muse", "POST"),
    res = new MockServerResponse();
  const ready = handleMuse(
    server,
    req as unknown as IncomingMessage,
    res as unknown as ServerResponse
  );
  req.receiveData(JSON.stringify(data));
  req.endData();
  await ready;
  return res.statusCode;
}

describe("Muse opt-in and resources", () => {
  it("never downloads on status or on enable; checks leader and opt-in at the management boundary", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { muse, server } = setup(false);
    expect(muse.view()).toMatchObject({
      installed: false,
      resources: false,
      enabled: false,
      sessions: [],
    });
    expect(await post(server, { action: "install" })).toBe(403);
    expect(await post(server, { action: "send", text: "task", model: "a", provider: "a" })).toBe(
      403
    );
    const on = setup(true);
    expect(on.muse.status().enabled).toBe(true);
    expect(await post(on.server, { action: "delete", id: "../other" })).toBe(400);
    expect(await post(on.server, { action: "select" })).toBe(200);
    Object.assign(on.server, { getRole: () => "follower" });
    expect(await post(on.server, { action: "install" })).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
    expect(fs.existsSync(museRoot())).toBe(false);
  });
  it("does not publish a truncated download or leave a partial archive behind", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("invalid")))
    );
    await expect(installResources(new AbortController().signal, vi.fn(), vi.fn())).rejects.toThrow(
      /incomplete|Unsupported/
    );
    expect(resourceStatus()).toMatchObject({ resources: false, installed: false });
  });
  it("rejects a checksum mismatch even when the length matches", async () => {
    const file = path.join(home, "archive");
    put(file);
    await expect(
      verify(file, { checksum: "123", url: "", size: 4 }, new AbortController().signal)
    ).rejects.toThrow("Checksum mismatch");
  });
  it("can cancel a pending install; rejects a second one and does not redownload on stop", async () => {
    const { muse } = setup(true);
    if (!muse.status().supported) {
      return;
    }
    const fetch = vi.fn(
      (_: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true })
        )
    );
    vi.stubGlobal("fetch", fetch);
    await muse.perform({ action: "install" });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await expect(muse.perform({ action: "install" })).rejects.toThrow("busy");
    await muse.stop();
    expect(muse.status()).toMatchObject({ phase: "idle", installed: false, resources: false });
    expect(muse.status().error).toBeUndefined();
  });
  it("removes only managed resources, including bundled caches, even after disabling", async () => {
    const { server, muse } = setup(false);
    const saved = thread();
    saveThread(saved);
    const runtime = path.join(museRoot(), "resources", "host");
    const system = path.join(home, ".config", "muse", "settings.json");
    const prev = path.join(home, ".ccrelay", "logs.db");
    const cache = path.join(threadsDir(), saved.id, "data/muse/skills/bundled/demo");
    const session = path.join(threadsDir(), saved.id, "data/muse/sessions/log");
    for (const file of [runtime, system, prev, cache, session]) {
      put(file);
    }
    expect(await post(server, { action: "remove" })).toBe(200);
    await vi.waitFor(() => expect(muse.status().phase).toBe("idle"));
    for (const file of [runtime, cache]) {
      expect(fs.existsSync(file)).toBe(false);
    }
    for (const file of [system, prev, session]) {
      expect(fs.readFileSync(file, "utf8")).toBe("test");
    }
    expect(muse.view().sessions).toEqual([]);
    expect(readThread(saved.id)).toEqual(saved);
    expect(history()).toHaveLength(1);
    await deleteThread(saved.id);
    expect(history()).toEqual([]);
    expect(fs.existsSync(session)).toBe(false);
  });
});
describe("Muse protocol adapter", () => {
  it("normalizes advertised tool identities in both directions including split SSE and UTF-8", async () => {
    const adapter = new MuseToolNames();
    const call = { type: "function_call", name: "mcp__ccrelay.get_stats" };
    const unrelated = { type: "function_call", name: "unknown.get_stats" };
    adapter.prepare({
      tools: [{ name: "mcp__ccrelay", tools: [{ name: "get_stats" }] }],
      input: [call, unrelated],
    });
    expect(call).toMatchObject({ namespace: "mcp__ccrelay", name: "get_stats" });
    expect(unrelated.name).toBe("unknown.get_stats");
    const text = `data: ${JSON.stringify({ item: { ...call, id: "item1" } })}\n\ndata: {"type":"response.function_call_arguments.done","item_id":"item1"}\n\ndata: {"delta":"成功"}\n\ndata: [DONE]\n\n`;
    let combined = "";
    for await (const chunk of adapter.stream(
      Readable.from([...Buffer.from(text)].map(b => Buffer.from([b])))
    )) {
      combined += chunk;
    }
    expect(combined.match(/mcp__ccrelay\.get_stats/g)).toHaveLength(2);
    expect(combined).toContain("成功");
    expect(combined).toContain("data: [DONE]");
  });
  it("never exposes reasoning text or tool data and reconciles partial and final messages", () => {
    const current = thread();
    const observe = observeThread(current, vi.fn());
    const send = (method: string, params: Record<string, unknown>) =>
      observe({ jsonrpc: "2.0", method, params });
    send("item/started", { item: { kind: "reasoning", itemId: "r", text: "private" } });
    send("item/delta", { itemId: "r", delta: "private" });
    send("item/started", { item: { kind: "agentMessage", itemId: "a" } });
    send("item/delta", { itemId: "a", delta: "Hello" });
    expect(current.messages[0].text).toBe("Hello");
    send("item/completed", { item: { kind: "agentMessage", itemId: "a", text: "Hello world" } });
    send("item/completed", {
      item: {
        kind: "toolCall",
        itemId: "t",
        tool: "get_stats",
        visibleOutput: "private",
        args: "private",
      },
    });
    send("session/contextUsage", { usedTokens: 120, windowTokens: 7000 });
    expect(current.context).toEqual({ used: 120, limit: 7000 });
    expect(current.messages.map(m => m.text)).toEqual(["Hello world", "get_stats"]);
    expect(JSON.stringify(current)).not.toContain("private");
  });
  it("does not silently reroute a conversation to another provider", () => {
    const server = {
      getRouter: () => ({
        resolve: () => ({ type: "forward" }),
        getCurrentProvider: () => ({ id: "a", enabled: true }),
      }),
      getModelCatalog: () => ({ isEnabled: () => false }),
    } as unknown as ProxyServer;
    expect(() => resolveMuseModel(server, "previous", "model")).toThrow("route changed");
    expect(resolveMuseModel(server, "a", "demo")).toMatchObject({
      providerId: "a",
      model: "demo",
      limit: 128000,
    });
  });
});

it("sends a full snapshot on reconnect, then replaces only the active turn", () => {
  const current = thread();
  const state: MuseView = { ...setup(true).muse.view(), phase: "running", current };
  current.messages = [
    { role: "user", id: "1", text: "earlier" },
    { role: "assistant", id: "2", text: "answer" },
  ];
  const initial = mergeMuseFrame(museFrame(state));
  const next = {
    ...state,
    current: {
      ...current,
      messages: [...current.messages, { role: "user" as const, id: "3", text: "next" }],
    },
  };
  const frame = museFrame(next, { id: current.id, length: 2 });
  expect(frame.keepMessages).toBe(2);
  expect(frame.current?.messages).toHaveLength(1);
  expect(mergeMuseFrame(frame, initial)).toEqual(next);
  expect(() => mergeMuseFrame(frame)).toThrow("Missing Muse history");
  expect(museFrame(next).current?.messages).toHaveLength(3);
});

it("uses a process-only loopback token and never opens the old stored-key profile", async () => {
  const resources = await import("@/agent/muse/resources");
  const bridge = await import("@/agent/muse/bridge");
  const { openHost } = await import("@/agent/muse/host");
  const { server } = setup(true);
  const legacy = path.join(museRoot(), "resources/home/config/muse/auth.json");
  put(legacy, "legacy-file-must-not-change");
  vi.stubEnv("META_API_KEY", "unrelated-parent-value");
  const close = vi.fn();
  vi.spyOn(bridge, "resolveMuseModel").mockReturnValue({
    model: "demo",
    providerId: "active",
    base: "http://example.invalid",
    limit: 128000,
    reasoning: false,
  });
  vi.spyOn(bridge, "createBridge").mockResolvedValue({
    origin: "http://127.0.0.1:43210",
    token: "temporary-bridge-value",
    close,
  });
  const spawn = vi.fn((options: import("@muse-code/sdk").MuseClientSpawnOptions) => {
    expect(options.env?.META_API_KEY).toBe("temporary-bridge-value");
    expect(options.env?.MUSE_SHELL_DROP_META_API_KEY).toBe("1");
    expect(options.args?.join(" ")).not.toContain("temporary-bridge-value");
    const dir = path.join(options.env!.XDG_CONFIG_HOME!, "muse");
    expect(fs.existsSync(path.join(dir, "auth.json"))).toBe(false);
    const settings = fs.readFileSync(path.join(dir, "settings.json"), "utf8");
    expect(settings).not.toContain("temporary-bridge-value");
    expect(settings).toContain("http://127.0.0.1:43210/openai");
    return Promise.reject(new Error("mock startup ended"));
  });
  vi.spyOn(resources, "loadSdk").mockResolvedValue({
    ["MuseClient"]: { spawn },
  } as unknown as typeof import("@muse-code/sdk"));
  try {
    await expect(
      openHost(server, thread(), new AbortController().signal, vi.fn(), vi.fn(), vi.fn())
    ).rejects.toThrow("mock startup ended");
    expect(spawn).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(process.env.META_API_KEY).toBe("unrelated-parent-value");
    expect(fs.readFileSync(legacy, "utf8")).toBe("legacy-file-must-not-change");
  } finally {
    vi.restoreAllMocks();
  }
});
