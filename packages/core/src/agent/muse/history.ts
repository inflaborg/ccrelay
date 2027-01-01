import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import type { NotificationObserver } from "@muse-code/sdk";
import type { MuseSummary } from "../../shared/muse";
import { atomicWrite } from "../../config/atomicFile";
import type { LocalThread } from "./host";
import { threadsDir } from "./resources";

export const threadId = z.string().uuid();
const folder = (id: string) => path.join(threadsDir(), threadId.parse(id));
export function summary({ id, title, model, provider, updated }: LocalThread): MuseSummary {
  return { id, title, model, provider, updated };
}
export function history() {
  const dir = threadsDir();
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap(entry => {
      if (!entry.isDirectory() || !threadId.safeParse(entry.name).success) {
        return [];
      }
      try {
        const record = JSON.parse(
          fs.readFileSync(path.join(folder(entry.name), "summary.json"), "utf8")
        ) as MuseSummary;
        return [{ ...record, id: entry.name }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.updated - a.updated);
}
export function saveThread(thread: LocalThread) {
  atomicWrite(path.join(folder(thread.id), "messages.json"), JSON.stringify(thread));
  atomicWrite(path.join(folder(thread.id), "summary.json"), JSON.stringify(summary(thread)));
}
export function readThread(id: string): LocalThread {
  const saved = JSON.parse(
    fs.readFileSync(path.join(folder(id), "messages.json"), "utf8")
  ) as LocalThread;
  return { ...saved, id };
}
export function deleteThread(id: string) {
  return fs.promises.rm(folder(id), { recursive: true, force: true, maxRetries: 3 });
}

// Only display agent text and public tool status, not reasoning, tool outputs or raw arguments.
export function observeThread(thread: LocalThread, notify: () => void): NotificationObserver {
  return ({ method, params: p }) => {
    if (!p) {
      return;
    }
    if (method === "session/contextUsage" && typeof p.usedTokens === "number") {
      thread.context = {
        used: p.usedTokens,
        limit: typeof p.windowTokens === "number" ? p.windowTokens : (thread.context?.limit ?? 0),
      };
      notify();
      return;
    }
    if (method === "item/delta") {
      const msg = thread.messages.find(m => m.id === p.itemId);
      if (
        msg?.role === "assistant" &&
        (!p.field || p.field === "text") &&
        typeof p.delta === "string"
      ) {
        msg.text += p.delta;
        notify();
      }
      return;
    }
    if (!["item/started", "item/updated", "item/completed"].includes(method)) {
      return;
    }
    const item = p.item as Record<string, unknown> | undefined;
    if (!item || typeof item.itemId !== "string") {
      return;
    }
    const agent = item.kind === "agentMessage";
    if (
      !agent &&
      item.kind !== "toolCall" &&
      item.kind !== "compaction" &&
      item.kind !== "subagent"
    ) {
      return;
    }
    const prev = thread.messages.find(m => m.id === item.itemId);
    const msg = prev ?? {
      id: item.itemId,
      role: agent ? ("assistant" as const) : ("tool" as const),
      text: "",
    };
    if (agent) {
      if (typeof item.text === "string") {
        msg.text = item.text;
      }
    } else {
      msg.text = typeof item.tool === "string" ? item.tool : String(item.kind);
    }
    msg.status = typeof item.status === "string" ? item.status : undefined;
    if (!prev) {
      thread.messages.push(msg);
    }
    notify();
  };
}
