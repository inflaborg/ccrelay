/* eslint-disable @typescript-eslint/naming-convention -- Muse settings.json and OS environment use wire keys. */
import * as path from "node:path";
import { promises as fs } from "node:fs";
import type { ApprovalHandler, MuseClient, NotificationObserver, Session } from "@muse-code/sdk";
import type { ProxyServer } from "../../server/handler";
import type { MuseThread } from "../../shared/muse";
import { atomicWrite } from "../../config/atomicFile";
import { createBridge, resolveMuseModel } from "./bridge";
import { loadSdk, museBinary, museRoot, threadsDir } from "./resources";

export interface LocalThread extends MuseThread {
  sessionId?: string;
}
export type Host = Awaited<ReturnType<typeof openHost>>;

/** The host only sees a CCRelay-owned, empty workspace, never the launch cwd,
 * shell environment, API bearer or a user's existing Muse installation. */
export async function openHost(
  server: ProxyServer,
  thread: LocalThread,
  signal: AbortSignal,
  observe: NotificationObserver,
  approval: ApprovalHandler,
  call: () => void
) {
  const selection = resolveMuseModel(server, thread.provider, thread.model);
  const startup = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
  const sdk = await loadSdk(startup);
  const home = path.join(museRoot(), "resources", "home");
  const workspace = path.join(home, "workspace");
  const data = path.join(threadsDir(), thread.id, "data");
  // Do not load the old config/muse/auth.json: a stored provider key can trigger
  // macOS Keychain migration even when HOME and XDG directories are isolated.
  const config = path.join(home, "runtime-config");
  const tmp = path.join(home, "tmp");
  for (const dir of [workspace, data, config, tmp]) {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  }
  const bridge = await createBridge(server, selection, call);
  let client: MuseClient | undefined;
  try {
    const settings = {
      schema_version: 1,
      provider: "meta",
      model: thread.model,
      endpoint_transport: { base_url: bridge.origin + "/openai", auth: "bearer" },
      model_catalog: [
        {
          provider_id: "meta",
          profile_id: "muse",
          model_id: thread.model,
          context_limit: selection.limit,
          is_default: true,
          display_label: thread.model,
        },
      ],
    };
    atomicWrite(path.join(config, "muse", "settings.json"), JSON.stringify(settings));
    const env: NodeJS.ProcessEnv = {
      // Per-host loopback token only. Never persist it as a Meta account credential.
      META_API_KEY: bridge.token,
      MUSE_SHELL_DROP_META_API_KEY: "1",
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: data,
      XDG_CACHE_HOME: path.join(home, "cache"),
      TMPDIR: tmp,
      TEMP: tmp,
      TMP: tmp,
      PATH:
        process.platform === "win32"
          ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32")
          : "/usr/bin:/bin",
    };
    if (process.platform === "win32") {
      Object.assign(env, {
        SystemRoot: process.env.SystemRoot,
        APPDATA: config,
        LOCALAPPDATA: data,
      });
    }
    startup.throwIfAborted();
    client = await sdk.MuseClient.spawn({
      museBin: museBinary(),
      args: [
        "serve",
        "--disable-shell",
        "--disable-write",
        "--disable-request-user-input",
        "--trust-workspace",
      ],
      clientInfo: { name: "ccrelay", version: "1.0" },
      cwd: workspace,
      env,
      signal: startup,
      shutdownTimeoutMs: 2500,
      refuseDeclaredBreakingSchema: true,
      capabilities: {
        requestedCapabilities: ["sessionMcp"],
        userInputDialogs: false,
        experimentalApi: true,
      },
    });
    startup.throwIfAborted();
    const options = {
      permissionProfile: ":read-only",
      requirePermissionProfile: true,
      config: {
        developerPrompt:
          "You are the read-only CCRelay assistant. Use the ccrelay MCP tools for local statistics, recent request metadata and configured search. The scratch directory is empty, not a user project. Do not request credentials or delegate to external services. Answer in the user’s language.",
        mcpServers: {
          ccrelay: {
            transport: "streamableHttp" as const,
            url: bridge.origin + "/mcp",
            headers: { Authorization: `Bearer ${bridge.token}` },
          },
        },
      },
    };
    const opening = thread.sessionId
      ? client.resumeSession({
          ...options,
          sessionId: thread.sessionId,
          onApproval: approval,
        })
      : client.startSession({
          ...options,
          workspaceRoot: workspace,
          providerId: "meta",
          modelId: thread.model,
        });
    const session = await abortable(opening, startup);
    thread.sessionId = session.sessionId;
    session.onApproval(approval);
    client.onNotification(n => {
      if (n.params?.sessionId === session.sessionId) {
        observe(n);
      }
    });
    const host = client;
    return {
      id: thread.id,
      thread,
      selection,
      session,
      exit: host.exit,
      async close() {
        bridge.close();
        await host.close();
      },
    };
  } catch (e) {
    bridge.close();
    await client?.close().catch(() => {});
    throw e;
  }
}

/** An SDK request can still be awaiting admission when the UI stops a job. */
async function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let cancel: () => void = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(new Error("Muse request stopped or timed out"));
    if (signal.aborted) {
      cancel();
    } else {
      signal.addEventListener("abort", cancel, { once: true });
    }
  });
  try {
    return await Promise.race([work, cancelled]);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

export async function runTurn(session: Session, text: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const turn = await abortable(session.sendUserTurn({ input: [{ type: "text", text }] }), signal);
  const cancel = () => {
    void turn.interrupt().catch(() => {});
  };
  if (signal.aborted) {
    cancel();
  } else {
    signal.addEventListener("abort", cancel, { once: true });
  }
  try {
    const result = await abortable(turn.completed, signal);
    if (result.kind !== "completed") {
      throw new Error("Muse session ended");
    }
    if (result.params.terminal !== "completed") {
      throw new Error(
        result.params.error?.message ?? result.params.reason ?? result.params.terminal
      );
    }
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
