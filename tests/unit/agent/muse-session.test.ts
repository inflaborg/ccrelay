import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as os from "node:os";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ApprovalHandler, NotificationObserver, Session } from "@muse-code/sdk";
import type { ProxyServer } from "@/server/handler";
import { MuseManager } from "@/agent/muse/manager";
import * as host from "@/agent/muse/host";
import * as resources from "@/agent/muse/resources";
import { resolveMuseModel } from "@/agent/muse/bridge";
import { readThread } from "@/agent/muse/history";

const provider = { id: "local", enabled: true, baseUrl: "http://example.invalid" };
const config = { experiments: { museAgent: true } };
const server = {
  getRole: () => "leader",
  getConfig: () => ({ configValue: config }),
  getRouter: () => ({ resolve: () => ({ type: "forward" }), getCurrentProvider: () => provider }),
  getModelCatalog: () => ({ isEnabled: () => false }),
} as unknown as ProxyServer;
const send = { action: "send" as const, provider: provider.id, model: "sample", text: "test" };
let manager: MuseManager;
let home: string;
let approve: ApprovalHandler;
let observe: NotificationObserver;
const close = vi.fn(() => Promise.resolve());
const idle = () => vi.waitFor(() => expect(manager.status().phase).toBe("idle"));
function ask(toolName: string) {
  return approve({
    approvalId: "approve1",
    toolName,
    rawArgs: "{}",
    availableChoices: [
      { decision: "approved", scope: "once", choiceId: "once" },
      { decision: "abort", choiceId: "no" },
    ],
  } as Parameters<ApprovalHandler>[0]);
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-host-"));
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  expect(os.homedir()).toBe(home);
  config.experiments.museAgent = true;
  manager = new MuseManager(server);
  vi.spyOn(resources, "resourceStatus").mockReturnValue({
    ...resources.resourceStatus(),
    installed: true,
    resources: true,
  });
  vi.spyOn(host, "openHost").mockImplementation((s, thread, _signal, observer, approval) => {
    observe = observer;
    approve = approval;
    thread.sessionId = "runtime-session";
    return Promise.resolve({
      thread,
      id: thread.id,
      selection: resolveMuseModel(s, thread.provider, thread.model),
      session: {} as Session,
      exit: new Promise<never>(() => {}),
      close,
    });
  });
  close.mockClear();
});
afterEach(async () => {
  await manager.stop();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});
describe("Muse session lifecycle", () => {
  it("reuses the host and its event target across turns, and persists the updated transcript", async () => {
    vi.spyOn(host, "runTurn").mockImplementation((_session, text) => {
      observe({
        jsonrpc: "2.0",
        method: "item/completed",
        params: { item: { itemId: text, kind: "agentMessage", text: "answer: " + text } },
      });
      return Promise.resolve();
    });
    await manager.perform(send);
    await idle();
    const id = manager.view().current!.id;
    await manager.perform({ action: "select" });
    expect(manager.view().current).toBeUndefined();
    await manager.perform({ action: "select", id });
    await manager.perform({ ...send, id, text: "follow" });
    await idle();
    expect(host.openHost).toHaveBeenCalledTimes(1);
    expect(readThread(id).messages.map(m => m.text)).toEqual([
      "test",
      "answer: test",
      "follow",
      "answer: follow",
    ]);
    expect(JSON.stringify(manager.view())).not.toContain("runtime-session");
    await manager.stop();
    expect(close).toHaveBeenCalledTimes(1);
    const reopened = new MuseManager(server);
    await reopened.perform({ action: "select", id });
    expect(reopened.view().current?.messages).toHaveLength(4);
  });
  it("requests explicit one-time approval and rejects unexpected tools", async () => {
    vi.spyOn(host, "runTurn").mockImplementation(async () => {
      expect(await ask("other")).toEqual({ choiceId: "no" });
      expect(await ask("mcp__ccrelay__get_stats")).toEqual({ choiceId: "once" });
    });
    await manager.perform(send);
    await vi.waitFor(() => expect(manager.view().approval?.id).toBe("approve1"));
    await expect(manager.perform(send)).rejects.toThrow("busy");
    await manager.perform({ action: "approve", id: "approve1", allow: true });
    await idle();
    expect(manager.view().approval).toBeUndefined();
    expect(manager.view().current?.messages).toHaveLength(1);
    await expect(
      manager.perform({ action: "approve", id: "approve1", allow: true })
    ).rejects.toThrow("expired");
  });
  it("rejects a pending approval on disable and prevents further runs", async () => {
    const decision = vi.fn();
    vi.spyOn(host, "runTurn").mockImplementation(async () => {
      decision(await ask("mcp__ccrelay__query_logs"));
    });
    await manager.perform(send);
    await vi.waitFor(() => expect(manager.view().approval).toBeTruthy());
    config.experiments.museAgent = false;
    await manager.stop();
    expect(decision).toHaveBeenCalledWith({ choiceId: "no" });
    expect(manager.view()).toMatchObject({ enabled: false, online: false, sessions: [] });
    expect(manager.view().current).toBeUndefined();
    expect(close).toHaveBeenCalledOnce();
    await expect(manager.perform(send)).rejects.toThrow("disabled");
  });
  it("does not interpret a failed terminal event as success", async () => {
    const session = {
      sendUserTurn: () =>
        Promise.resolve({
          completed: Promise.resolve({
            kind: "completed",
            params: { terminal: "failed", error: { message: "Provider unavailable" } },
          }),
        }),
    } as unknown as Session;
    await expect(host.runTurn(session, "go", new AbortController().signal)).rejects.toThrow(
      "Provider unavailable"
    );
  });
  it("interrupts even when the host never acknowledges completion", async () => {
    const abort = new AbortController();
    const interrupt = vi.fn(() => Promise.resolve());
    const session = {
      sendUserTurn: () => Promise.resolve({ interrupt, completed: new Promise(() => {}) }),
    } as unknown as Session;
    const job = host.runTurn(session, "go", abort.signal);
    await new Promise(r => setTimeout(r, 5));
    abort.abort();
    await expect(job).rejects.toThrow("stopped");
    expect(interrupt).toHaveBeenCalledOnce();
  });
});
