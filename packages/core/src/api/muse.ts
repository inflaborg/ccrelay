import type * as http from "node:http";
import { z } from "zod";
import { sendJson, parseJsonBody } from "./httpJson";
import type { ProxyServer } from "../server/handler";
import { museFrame } from "../shared/muse";
import { threadId } from "../agent/muse/history";

const action = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["install", "stop", "remove", "interrupt"]) }),
  z.object({ action: z.literal("approve"), id: z.string().max(128), allow: z.boolean() }),
  z.object({ action: z.literal("select"), id: threadId.optional() }),
  z.object({ action: z.literal("delete"), id: threadId }),
  z.object({
    action: z.literal("send"),
    id: threadId.optional(),
    provider: z.string().min(1).max(512),
    model: z.string().trim().min(1).max(1024),
    text: z.string().trim().min(1).max(200000),
  }),
]);
export async function handleMuse(
  server: ProxyServer | null,
  req: http.IncomingMessage,
  res: http.ServerResponse
) {
  if (!server || server.getRole() !== "leader") {
    return sendJson(res, 503, { message: "Muse requires the active CCRelay server" });
  }
  const muse = server.muse;
  if (!muse) {
    return sendJson(res, 404, { message: "Feature unavailable on this host" });
  }
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    if (req.url?.split("?")[0] !== "/ccrelay/api/muse/events") {
      return sendJson(res, 200, muse.status());
    }
    if (!muse.enabled) {
      return sendJson(res, 403, { message: "Muse Code Agent is disabled" });
    }
    res.writeHead(200, { ["content-type"]: "text/event-stream" });
    let previous: { id: string; length: number } | undefined;
    let missed = false;
    const send = () => {
      if (res.destroyed || res.writableEnded) {
        return;
      }
      missed = res.writableNeedDrain;
      if (missed) {
        return;
      }
      try {
        const view = muse.view();
        res.write(`data: ${JSON.stringify(museFrame(view, previous))}\n\n`);
        previous = view.current
          ? { id: view.current.id, length: view.current.messages.length }
          : undefined;
      } catch {
        res.end();
        return;
      }
      if (!muse.enabled) {
        res.end();
      }
    };
    const unsubscribe = muse.subscribe(send);
    const ping = setInterval(() => {
      if (!res.writableNeedDrain) {
        res.write(": ping\n\n");
      }
    }, 15000);
    res.on("close", () => {
      clearInterval(ping);
      unsubscribe();
    });
    res.on("drain", () => {
      if (missed) {
        send();
      }
    });
    send();
    return;
  }
  if (req.method !== "POST") {
    return sendJson(res, 405, { message: "Unsupported method" });
  }
  const result = action.safeParse(await parseJsonBody(req).catch(() => null));
  if (!result.success) {
    return sendJson(res, 400, { message: "Invalid Muse action" });
  }
  if (!muse.enabled && !["stop", "remove"].includes(result.data.action)) {
    return sendJson(res, 403, { message: "Muse Code Agent is disabled" });
  }
  try {
    await muse.perform(result.data);
    sendJson(res, 200, muse.status());
  } catch (e) {
    sendJson(res, 409, { message: e instanceof Error ? e.message : "Muse action failed" });
  }
}
