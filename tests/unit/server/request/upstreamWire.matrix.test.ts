/* eslint-disable @typescript-eslint/naming-convention -- wire field names in fixtures */

import { describe, expect, it } from "vitest";
import { BodyProcessor } from "@/server/request/bodyProcessor";
import type { RoutingContext } from "@/server/request/context";
import type { Provider, ProviderType } from "@/types";

function provider(
  baseUrl: string,
  providerType: ProviderType,
  extra: Partial<Provider> = {}
): Provider {
  return {
    id: "p",
    name: "P",
    baseUrl,
    mode: "inject",
    providerType,
    apiKey: "k",
    ...extra,
  };
}

function routing(
  p: Provider,
  surface: RoutingContext["clientSurface"],
  path: string
): RoutingContext {
  return {
    blocked: false,
    method: "POST",
    path,
    provider: p,
    clientHeaders: {},
    headers: {},
    targetUrl: `${p.baseUrl}${path}`,
    targetPath: path,
    targetQuery: "",
    isRouted: true,
    isOpenAIProvider: p.providerType !== "anthropic",
    clientSurface: surface,
  };
}

function parse(buf: Buffer): Record<string, unknown> {
  return JSON.parse(buf.toString("utf-8")) as Record<string, unknown>;
}

const CLAUDE_SEARCH = {
  model: "grok-4.7",
  max_tokens: 64,
  messages: [{ role: "user", content: "Search." }],
  tools: [{ type: "web_search_20250305", name: "web_search" }],
};

const CLAUDE_PLAIN = {
  model: "grok-4.7",
  max_tokens: 64,
  messages: [{ role: "user", content: "Hi" }],
};

const CHAT_SEARCH = {
  model: "grok-4.7",
  messages: [{ role: "user", content: "Search." }],
  tools: [{ type: "web_search" }],
};

const CHAT_PLAIN = {
  model: "grok-4.7",
  messages: [{ role: "user", content: "Hi" }],
};

const CODEX_SEARCH = {
  model: "grok-4.7",
  input: "Search.",
  tools: [{ type: "web_search" }],
};

const CODEX_NAMESPACE = {
  model: "grok-4.7",
  input: "Hi",
  tools: [{ type: "namespace", name: "mcp", tools: [{ type: "function", name: "ping" }] }],
};

const HOSTS = {
  xai: "https://api.grok.com/v1",
  azure: "https://example.cognitiveservices.azure.com/openai/v1",
  mimo: "https://api.xiaomimimo.com/v1",
  plain: "https://api.example.com/v1",
} as const;

describe("upstream wire matrix", () => {
  it("never sends openai_chat to /responses", () => {
    for (const host of Object.values(HOSTS)) {
      const p = provider(host, "openai_chat");
      for (const [surface, path, body] of [
        ["anthropic", "/v1/messages", CLAUDE_SEARCH],
        ["openai", "/chat/completions", CHAT_SEARCH],
        ["openai_responses", "/responses", CODEX_SEARCH],
      ] as const) {
        const rt = routing(p, surface, path);
        new BodyProcessor().process(Buffer.from(JSON.stringify(body)), rt, false);
        expect(rt.targetPath, `${host} ${surface}`).not.toContain("responses");
      }
    }
  });

  it("never sends openai_responses to /chat/completions", () => {
    const p = provider(HOSTS.xai, "openai_responses");
    for (const [surface, path, body] of [
      ["anthropic", "/v1/messages", CLAUDE_PLAIN],
      ["openai", "/chat/completions", CHAT_PLAIN],
      ["openai_responses", "/responses", CODEX_SEARCH],
    ] as const) {
      const rt = routing(p, surface, path);
      new BodyProcessor().process(Buffer.from(JSON.stringify(body)), rt, false);
      expect(rt.targetPath, surface).toContain("responses");
    }
  });

  it("does not let rules reroute anthropic providers", () => {
    const p = provider("https://api.anthropic.com", "anthropic");
    const rt = routing(p, "openai", "/chat/completions");
    new BodyProcessor().process(Buffer.from(JSON.stringify(CHAT_SEARCH)), rt, false);
    expect(rt.targetPath).toContain("messages");
  });

  it("sends Claude and Chat search to Responses on openai + xAI or Azure", () => {
    for (const host of [HOSTS.xai, HOSTS.azure]) {
      const p = provider(host, "openai");
      const claude = routing(p, "anthropic", "/v1/messages");
      const claudeOut = new BodyProcessor().process(
        Buffer.from(JSON.stringify(CLAUDE_SEARCH)),
        claude,
        false
      );
      expect(claude.targetPath, host).toBe("/responses");
      expect(claudeOut.upstreamWire).toBe("responses");

      const chat = routing(p, "openai", "/chat/completions");
      new BodyProcessor().process(Buffer.from(JSON.stringify(CHAT_SEARCH)), chat, false);
      expect(chat.targetPath, host).toBe("/responses");
    }
  });

  it("keeps Chat search on Chat when no rule asks for Responses", () => {
    const p = provider(HOSTS.plain, "openai");
    const rt = routing(p, "openai", "/chat/completions");
    const out = new BodyProcessor().process(Buffer.from(JSON.stringify(CHAT_SEARCH)), rt, false);
    expect(rt.targetPath).toContain("chat/completions");
    expect(out.upstreamWire).toBe("chat");
  });

  it("keeps MiMo Claude search on Chat", () => {
    const p = provider(HOSTS.mimo, "openai");
    const rt = routing(p, "anthropic", "/v1/messages");
    new BodyProcessor().process(Buffer.from(JSON.stringify(CLAUDE_SEARCH)), rt, false);
    expect(rt.targetPath).toContain("chat/completions");
  });

  it("sends xAI Codex namespace tools to Chat on openai and keeps them on openai_responses", () => {
    const full = provider(HOSTS.xai, "openai");
    const fullRt = routing(full, "openai_responses", "/responses");
    new BodyProcessor().process(Buffer.from(JSON.stringify(CODEX_NAMESPACE)), fullRt, false);
    expect(fullRt.targetPath).toContain("chat/completions");

    const only = provider(HOSTS.xai, "openai_responses");
    const onlyRt = routing(only, "openai_responses", "/responses");
    new BodyProcessor().process(Buffer.from(JSON.stringify(CODEX_NAMESPACE)), onlyRt, false);
    expect(onlyRt.targetPath).toContain("responses");
  });

  it("honors a manual xAI rule on a custom domain", () => {
    const p = provider(HOSTS.plain, "openai", { platformRule: "xai" });
    const rt = routing(p, "openai", "/chat/completions");
    new BodyProcessor().process(Buffer.from(JSON.stringify(CHAT_SEARCH)), rt, false);
    expect(rt.targetPath).toBe("/responses");
  });

  it("honors legacy openaiCompat azure_openai", () => {
    const p = provider(HOSTS.plain, "openai", { openaiCompat: "azure_openai" });
    const rt = routing(p, "anthropic", "/v1/messages");
    new BodyProcessor().process(Buffer.from(JSON.stringify(CLAUDE_SEARCH)), rt, false);
    expect(rt.targetPath).toBe("/responses");
  });

  it("sets store false and maps response_format when Chat converts to Responses", () => {
    const p = provider(HOSTS.plain, "openai_responses");
    const rt = routing(p, "openai", "/chat/completions");
    const out = new BodyProcessor().process(
      Buffer.from(
        JSON.stringify({
          ...CHAT_PLAIN,
          response_format: { type: "json_object" },
          stop: ["END"],
        })
      ),
      rt,
      false
    );
    const body = parse(out.body);
    expect(body.store).toBe(false);
    expect(body.text).toEqual({ format: { type: "json_object" } });
    expect(body.stop).toBeUndefined();
  });
});
