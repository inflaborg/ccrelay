import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleMuse } from "../../api/muse";
import type { ApprovalHandler } from "@muse-code/sdk";
import type { ProxyServer } from "../../server/handler";
import type { MuseAction, MusePhase, MuseStatus, MuseSummary, MuseView } from "../../shared/muse";
import { openHost, runTurn, type Host, type LocalThread } from "./host";
import { history, readThread, deleteThread, saveThread, observeThread, summary } from "./history";
import { installResources, resourceStatus, removeResources } from "./resources";
import { resolveMuseModel } from "./bridge";

type Approval = NonNullable<MuseView["approval"]> & { answer: (allow: boolean) => void };
function message(e: unknown) {
  return e instanceof Error ? e.message.slice(0, 500) : "Muse operation failed";
}

/** One leader, one foreground turn. Webviews can reconnect without re-submitting it. */
export class MuseManager {
  private host?: Host;
  private current?: LocalThread;
  private sessions?: MuseSummary[];
  private phase: MusePhase = "idle";
  private received = 0;
  private error?: string;
  private job?: Promise<void>;
  private controller?: AbortController;
  private stopping?: Promise<void>;
  private pending = new Map<string, Approval>();
  private listeners = new Set<() => void>();
  private idleTimer?: NodeJS.Timeout;
  private timer?: NodeJS.Timeout;
  constructor(private readonly server: ProxyServer) {}
  handleRequest(req: IncomingMessage, res: ServerResponse) {
    return handleMuse(this.server, req, res);
  }
  get enabled() {
    return this.server.getConfig().configValue.experiments?.museAgent === true;
  }
  status(): MuseStatus {
    return {
      ...resourceStatus(),
      enabled: this.enabled,
      phase: this.phase,
      online: !!this.host,
      received: this.received,
      error: this.error,
    };
  }
  view(): MuseView {
    const status = this.status();
    if (!status.enabled) {
      return { ...status, sessions: [] };
    }
    const sessions = (this.sessions ??= history());
    const approval = this.pending.values().next().value;
    const current = this.current;
    return {
      ...status,
      sessions,
      current: current
        ? {
            ...summary(current),
            messages: current.messages,
            context: current.context,
            calls: current.calls,
          }
        : undefined,
      approval: approval
        ? { id: approval.id, tool: approval.tool, args: approval.args }
        : undefined,
    };
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private emit = () => {
    if (this.timer || !this.listeners.size) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      for (const f of this.listeners) {
        f();
      }
    }, 80);
  };
  private approval: ApprovalHandler = request => {
    const reject = request.availableChoices.find(
      c => c.decision === "abort" || c.decision === "denied"
    );
    const allow = request.availableChoices.find(
      c => c.scope === "once" && c.decision === "approved"
    );
    if (!reject) {
      throw new Error("No safe approval choice");
    }
    if (
      !allow ||
      !this.enabled ||
      this.controller?.signal.aborted ||
      !/^mcp__ccrelay__(get_stats|query_logs|web_search)$/.test(request.toolName)
    ) {
      return { choiceId: reject.choiceId };
    }
    return new Promise(resolve => {
      const id = request.approvalId;
      this.pending.get(id)?.answer(false);
      const timeout = setTimeout(() => this.pending.get(id)?.answer(false), 120000);
      this.pending.set(id, {
        id,
        tool: request.toolName,
        args: request.rawArgs.slice(0, 2200),
        answer: ok => {
          clearTimeout(timeout);
          this.pending.delete(id);
          this.emit();
          resolve({ choiceId: ok ? allow.choiceId : reject.choiceId });
        },
      });
      this.emit();
    });
  };
  private denyPending() {
    for (const p of this.pending.values()) {
      p.answer(false);
    }
  }
  private async closeHost() {
    clearTimeout(this.idleTimer);
    const prior = this.host;
    this.host = undefined;
    await prior?.close();
  }
  private scheduleIdle() {
    if (!this.host) {
      return;
    }
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      void this.stop();
    }, 10 * 60_000);
    this.idleTimer.unref();
  }
  private start(phase: MusePhase, work: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    this.controller = controller;
    this.error = undefined;
    this.phase = phase;
    clearTimeout(this.idleTimer);
    this.job = Promise.resolve()
      .then(() => work(controller.signal))
      .catch(e => {
        if (!controller.signal.aborted) {
          this.error = message(e);
        }
      })
      .finally(() => {
        this.denyPending();
        this.job = undefined;
        this.controller = undefined;
        if (this.phase !== "stopping") {
          this.phase = "idle";
          this.scheduleIdle();
        }
        this.emit();
      });
    this.emit();
  }
  async stop() {
    if (this.stopping) {
      return this.stopping;
    }
    this.phase = "stopping";
    this.emit();
    this.controller?.abort();
    this.denyPending();
    this.stopping = (async () => {
      try {
        await this.job;
        await this.closeHost();
      } catch (e) {
        this.error = message(e);
      } finally {
        this.stopping = undefined;
        this.phase = "idle";
        this.emit();
      }
    })();
    return this.stopping;
  }
  private async turn(thread: LocalThread, text: string, signal: AbortSignal) {
    try {
      const selection = resolveMuseModel(this.server, thread.provider, thread.model);
      if (
        this.host?.id !== thread.id ||
        this.host.selection.limit !== selection.limit ||
        this.host.selection.base !== selection.base ||
        this.host.selection.reasoning !== selection.reasoning
      ) {
        await this.closeHost();
        signal.throwIfAborted();
        const host = await openHost(
          this.server,
          thread,
          signal,
          observeThread(thread, this.emit),
          this.approval,
          () => {
            if (this.phase !== "running" || thread.calls >= 32) {
              throw new Error("Turn request limit reached");
            }
            thread.calls++;
            this.emit();
          }
        );
        this.host = host;
        void host.exit.then(() => {
          if (this.host === host) {
            this.host = undefined;
            void host.close().catch(() => {});
            this.emit();
          }
        });
      }
      signal.throwIfAborted();
      saveThread(thread);
      this.phase = "running";
      this.emit();
      await runTurn(this.host.session, text, signal);
    } catch (e) {
      thread.messages.push({
        id: randomUUID(),
        role: signal.aborted ? "cancelled" : "error",
        text: signal.aborted ? "" : message(e),
      });
      await this.closeHost();
    } finally {
      for (const m of thread.messages) {
        if (m.status === "inProgress") {
          m.status = signal.aborted ? "cancelled" : "failed";
        }
      }
      saveThread(thread);
    }
  }
  // Active SDK callbacks refer to the in-memory thread, not a fresh JSON copy.
  private getThread(id: string) {
    return this.host?.id === id ? this.host.thread : readThread(id);
  }
  async perform(input: MuseAction) {
    if (input.action === "stop") {
      await this.stop();
      return;
    }
    if (input.action === "remove") {
      if (this.phase === "removing") {
        return;
      }
      await this.stop();
      if (this.phase !== "idle") {
        throw new Error("Muse is busy");
      }
      this.start("removing", async () => {
        await removeResources();
        this.received = 0;
      });
      return;
    }
    if (!this.enabled) {
      throw new Error("Muse Code Agent is disabled");
    }
    if (input.action === "approve") {
      const pending = this.pending.get(input.id);
      if (!pending) {
        throw new Error("Approval expired");
      }
      pending.answer(input.allow);
      return;
    }
    if (input.action === "interrupt") {
      if (this.phase === "running" || this.phase === "starting") {
        await this.stop();
      }
      return;
    }
    if (this.phase !== "idle") {
      throw new Error("Muse is busy");
    }
    if (input.action === "install") {
      if (resourceStatus().installed) {
        return;
      }
      this.received = 0;
      this.start("downloading", signal =>
        installResources(
          signal,
          n => {
            this.received += n;
            this.emit();
          },
          () => {
            this.phase = "verifying";
            this.emit();
          }
        )
      );
      return;
    }
    if (input.action === "delete") {
      this.start("removing", async () => {
        if (this.host?.id === input.id) {
          await this.closeHost();
        }
        await deleteThread(input.id);
        if (this.current?.id === input.id) {
          this.current = undefined;
        }
        this.sessions = history();
      });
      return;
    }
    if (input.action === "select") {
      this.current = input.id ? this.getThread(input.id) : undefined;
      this.error = undefined;
      this.emit();
      return;
    }
    if (input.action !== "send" || !resourceStatus().installed) {
      throw new Error("Install Muse first");
    }
    resolveMuseModel(this.server, input.provider, input.model);
    const thread: LocalThread = input.id
      ? this.getThread(input.id)
      : {
          id: randomUUID(),
          title: input.text.slice(0, 64),
          provider: input.provider,
          model: input.model,
          updated: Date.now(),
          calls: 0,
          messages: [],
        };
    if (thread.provider !== input.provider || thread.model !== input.model) {
      throw new Error("Start a new conversation to switch models");
    }
    thread.updated = Date.now();
    thread.calls = 0;
    thread.messages.push({ id: randomUUID(), role: "user", text: input.text });
    saveThread(thread);
    this.sessions = [
      summary(thread),
      ...(this.sessions ?? history()).filter(t => t.id !== thread.id),
    ];
    this.current = thread;
    this.start("starting", signal => this.turn(thread, input.text, signal));
  }
}
