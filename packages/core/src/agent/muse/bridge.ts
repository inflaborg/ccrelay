import * as http from "node:http";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import type { ProxyServer } from "../../server/handler";
import { sendJson } from "../../api/httpJson";
import { getEnabledDatabase } from "../../database";
import { activeModelProfile } from "../../config/modelProfiles";
import { defaultModelCapabilities } from "../../converter/model-meta/profiles";
import { mappedModelId } from "../../server/request/modelMapping";
import { isWebSearchBackendReady, runPlainWebSearch } from "../../services/web-search";

const proxyPath = "/openai/responses";
export function resolveMuseModel(server: ProxyServer, providerId: string, model: string) {
  const route = server.getRouter().resolve(proxyPath);
  const smart = server.getModelCatalog();
  const entry = smart.isEnabled() ? smart.resolveModelWireId(model) : undefined;
  const provider = entry
    ? server.getConfig().getProvider(entry.providerId)
    : server.getRouter().getCurrentProvider();
  if (
    route.type !== "forward" ||
    !provider ||
    provider.enabled === false ||
    provider.id !== providerId ||
    (smart.isEnabled() && entry?.publicId !== model) ||
    (route.isRouted && route.provider.id !== providerId)
  ) {
    throw new Error(
      "The selected model route changed. Check the provider or start a new conversation."
    );
  }
  const modelId = mappedModelId(entry?.upstreamModelId ?? model, provider, false);
  const meta =
    activeModelProfile({ modelId, providerId })?.global ?? defaultModelCapabilities(modelId);
  return {
    model,
    providerId,
    limit: meta.contextWindow,
    reasoning: meta.reasoning,
    base: provider.baseUrl,
  };
}

type Row = Record<string, unknown>;
function row(v: unknown): v is Row {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
// Muse 1.5 consumes namespace.name; Responses uses separate fields. Only
// translate identities actually advertised by this host, never split arbitrary IDs.
export class MuseToolNames {
  private names = new Map<string, { namespace: string; name: string }>();
  private ids = new Map<string, string>();
  prepare(body: Row) {
    if (Array.isArray(body.tools)) {
      for (const group of body.tools) {
        if (!row(group) || typeof group.name !== "string" || !Array.isArray(group.tools)) {
          continue;
        }
        for (const tool of group.tools) {
          if (row(tool) && typeof tool.name === "string") {
            this.names.set(`${group.name}.${tool.name}`, {
              namespace: group.name,
              name: tool.name,
            });
          }
        }
      }
    }
    if (Array.isArray(body.input)) {
      for (const item of body.input) {
        if (row(item) && item.type === "function_call" && typeof item.name === "string") {
          Object.assign(item, this.names.get(item.name));
        }
      }
    }
  }
  private patch(obj: unknown) {
    if (!row(obj)) {
      return;
    }
    if (obj.type === "function_call" || obj.type === "response.function_call_arguments.done") {
      const key = `${String(obj.namespace)}.${String(obj.name)}`;
      if (this.names.has(key)) {
        obj.name = key;
        if (typeof obj.id === "string") {
          this.ids.set(obj.id, key);
        }
      } else if (typeof obj.item_id === "string" && this.ids.has(obj.item_id)) {
        obj.name = this.ids.get(obj.item_id);
      }
    }
  }
  line(line: string) {
    if (!line.startsWith("data:")) {
      return line;
    }
    const value = line.slice(5).trim();
    if (!value || value === "[DONE]") {
      return line;
    }
    const event: unknown = JSON.parse(value);
    if (!row(event)) {
      return line;
    }
    this.patch(event);
    this.patch(event.item);
    if (row(event.response) && Array.isArray(event.response.output)) {
      for (const item of event.response.output) {
        this.patch(item);
      }
    }
    return `data: ${JSON.stringify(event)}`;
  }
  async *stream(source: AsyncIterable<Buffer>) {
    const decoder = new TextDecoder();
    let pending = "";
    for await (const buf of source) {
      const lines = (pending + decoder.decode(buf, { stream: true })).split("\n");
      pending = lines.pop() ?? "";
      if (lines.length) {
        yield lines.map(l => this.line(l)).join("\n") + "\n";
      }
    }
    pending += decoder.decode();
    if (pending) {
      yield this.line(pending);
    }
  }
}

// Private, stateless Streamable HTTP MCP. No filesystem, request bodies,
// headers, arbitrary URLs or management methods are exposed to the model.
function tools(server: ProxyServer) {
  const search = server.getConfig().webSearchConfig;
  const tool = (name: string, description: string, properties: Row = {}) => ({
    name,
    description,
    inputSchema: { type: "object", properties, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false },
  });
  return [
    tool("get_stats", "Read CCRelay request and token totals for the last 24 hours."),
    tool(
      "query_logs",
      "List up to 20 recent requests: provider, model, status, latency and token counts only."
    ),
    ...(search && isWebSearchBackendReady(search)
      ? [
          tool("web_search", "Search using the configured CCRelay search provider.", {
            query: { type: "string" },
          }),
        ]
      : []),
  ];
}
async function toolResult(server: ProxyServer, name: string, args: unknown) {
  if (name === "web_search") {
    const search = server.getConfig().webSearchConfig;
    if (!search || !isWebSearchBackendReady(search)) {
      throw new Error("Search unavailable");
    }
    const { query } = z.object({ query: z.string().trim().min(1).max(2000) }).parse(args);
    const result = await runPlainWebSearch(query, search);
    return result.results
      .slice(0, 6)
      .map(r => ({ title: r.title, url: r.url, content: r.content.slice(0, 1500) }));
  }
  const db = getEnabledDatabase();
  if (!db) {
    throw new Error("No database");
  }
  if (name === "get_stats") {
    return db.getStats({ since: Date.now() - 86400000 });
  }
  if (name === "query_logs") {
    return (await db.queryLogs({ limit: 20 })).logs.map(
      ({
        timestamp,
        providerId,
        model,
        statusCode,
        duration,
        inputTokens,
        outputTokens,
        cacheTokens,
      }) => ({
        timestamp,
        providerId,
        model,
        statusCode,
        duration,
        inputTokens,
        outputTokens,
        cacheTokens,
      })
    );
  }
  throw new Error("Unknown tool");
}
async function mcp(server: ProxyServer, body: Row, res: http.ServerResponse) {
  const { id, method } = body;
  const params = row(body.params) ? body.params : {};
  if (id === undefined) {
    res.writeHead(202);
    res.end();
    return;
  }
  const reply = (result: unknown) => sendJson(res, 200, { jsonrpc: "2.0", id, result });
  if (method === "initialize") {
    return reply({
      protocolVersion: params.protocolVersion,
      serverInfo: { name: "ccrelay", version: "1.0" },
      capabilities: { tools: {} },
    });
  }
  if (method === "ping") {
    return reply({});
  }
  if (method === "tools/list") {
    return reply({ tools: tools(server) });
  }
  if (method === "tools/call" && typeof params.name === "string") {
    try {
      const result = await toolResult(server, params.name, params.arguments);
      return reply({ content: [{ type: "text", text: JSON.stringify(result).slice(0, 24000) }] });
    } catch {
      return reply({
        isError: true,
        content: [{ type: "text", text: "Tool unavailable or invalid input" }],
      });
    }
  }
  sendJson(res, 200, { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
}

export async function createBridge(
  server: ProxyServer,
  selection: ReturnType<typeof resolveMuseModel>,
  onCall: () => void
) {
  const token = randomBytes(32).toString("hex");
  const pending = new Set<AbortController>();
  async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    if (req.headers.authorization !== `Bearer ${token}` || req.headers.origin) {
      res.writeHead(403).end();
      return;
    }
    if (req.method !== "POST" || (req.url !== "/mcp" && req.url !== proxyPath)) {
      res.writeHead(405).end();
      return;
    }
    let text = "";
    req.setEncoding("utf8");
    for await (const part of req) {
      text += String(part);
      if (text.length > 32 * 1024 * 1024) {
        res.writeHead(413).end();
        return;
      }
    }
    const body: unknown = JSON.parse(text);
    if (!row(body)) {
      throw new Error("Invalid request");
    }
    if (req.url === "/mcp") {
      return mcp(server, body, res);
    }
    const origin = server.localProxyOrigin();
    if (
      !origin ||
      body.model !== selection.model ||
      resolveMuseModel(server, selection.providerId, selection.model).base !== selection.base
    ) {
      res.writeHead(409).end();
      return;
    }
    const names = new MuseToolNames();
    names.prepare(body);
    if (!selection.reasoning) {
      delete body.reasoning;
      delete body.include;
    }
    const controller = new AbortController();
    pending.add(controller);
    res.on("close", () => controller.abort());
    try {
      onCall();
      const config = server.getConfig();
      const upstream = await fetch(origin + proxyPath, {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: {
          ["content-type"]: "application/json",
          ...(config.apiKeysConfig.enabled
            ? { authorization: `Bearer ${config.getApiBearerToken()}` }
            : {}),
        },
        body: JSON.stringify(body),
      });
      const mime = upstream.headers.get("content-type") ?? "application/json";
      res.writeHead(upstream.status, { ["content-type"]: mime });
      if (!upstream.body) {
        res.end();
        return;
      }
      const source = Readable.fromWeb(
        upstream.body as import("node:stream/web").ReadableStream<Uint8Array>
      );
      if (upstream.ok && mime.includes("text/event-stream")) {
        await pipeline(names.stream(source), res);
      } else {
        await pipeline(source, res);
      }
    } finally {
      pending.delete(controller);
    }
  }
  const service = http.createServer((req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) {
        sendJson(res, 502, { error: "Muse relay request failed" });
      } else {
        res.destroy();
      }
    });
  });
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  const addr = service.address();
  if (!addr || typeof addr === "string") {
    throw new Error("No loopback port");
  }
  return {
    origin: `http://127.0.0.1:${addr.port}`,
    token,
    close() {
      for (const c of pending) {
        c.abort();
      }
      service.close();
      service.closeAllConnections();
    },
  };
}
