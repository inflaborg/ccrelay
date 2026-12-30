/* eslint-disable @typescript-eslint/naming-convention -- wire field names in fixtures */

import { describe, expect, it } from "vitest";
import { restoreResponsesToolName } from "@/converter/adapters/responses-tool-namespace";
import { BodyProcessor } from "@/server/request/bodyProcessor";
import type { RoutingContext } from "@/server/request/context";
import type { Provider } from "@/types";
import fixtures from "../../converter/platform-transforms/grok/fixtures/codex-tool-schemas.json";

const automation = fixtures.find(t => t.name.endsWith("automation_update"))!;
const removeAttachment = fixtures.find(t => t.name.endsWith("remove_attachment"))!;

function provider(baseUrl: string, extra: Partial<Provider> = {}): Provider {
  return {
    id: "p",
    name: "P",
    baseUrl,
    mode: "inject",
    providerType: "openai_chat",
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
    isOpenAIProvider: true,
    clientSurface: surface,
  };
}

function parse(buf: Buffer): Record<string, unknown> {
  return JSON.parse(buf.toString("utf-8")) as Record<string, unknown>;
}

function chatToolParams(body: Record<string, unknown>, name: string): Record<string, unknown> {
  const tools = body.tools as Array<{
    function?: { name?: string; parameters?: Record<string, unknown> };
  }>;
  const hit = tools.find(t => t.function?.name === name);
  return hit?.function?.parameters ?? {};
}

const XAI = provider("https://api.grok.com/v1");
const AZURE_GROK = provider("https://llm-router.internal.hysp.org/v1", {
  openaiCompat: "azure_openai",
});

describe("BodyProcessor Grok Codex (Responses → Chat)", () => {
  const codexBody = {
    model: "grok-4.7",
    stream: true,
    input: [{ role: "user", content: "View automation demo-1." }],
    reasoning: { effort: "high" },
    tools: [
      {
        type: "namespace",
        name: "mcp__codex_app",
        tools: [
          {
            type: "function",
            name: "automation_update",
            parameters: automation.parameters,
          },
          {
            type: "function",
            name: "remove_attachment",
            parameters: removeAttachment.parameters,
          },
        ],
      },
    ],
  };

  it("inlines unions and keeps reasoning_effort on xAI", () => {
    const rt = routing(XAI, "openai_responses", "/responses");
    const out = new BodyProcessor().process(Buffer.from(JSON.stringify(codexBody)), rt, false);
    const body = parse(out.body);
    expect(rt.targetPath).toContain("chat/completions");
    expect(body.reasoning_effort).toBe("high");
    const params = chatToolParams(body, "mcp__codex_app__automation_update");
    const branches = params.oneOf as Array<Record<string, unknown>>;
    expect(branches).toHaveLength(6);
    expect(branches.every(b => b.type === "object" && b.$ref === undefined)).toBe(true);
    expect(chatToolParams(body, "mcp__codex_app__remove_attachment").oneOf).toHaveLength(3);
    expect(
      out.originalResponsesEcho?.toolNameAliases?.["mcp__codex_app__automation_update"]
    ).toEqual({
      namespace: "mcp__codex_app",
      name: "automation_update",
    });
    expect(
      restoreResponsesToolName("mcp__codex_app__automation_update", out.originalResponsesEcho)
    ).toEqual({ name: "automation_update", namespace: "mcp__codex_app" });
  });

  it("merges unions and keeps reasoning_effort on Azure Grok", () => {
    const rt = routing(AZURE_GROK, "openai_responses", "/responses");
    const mapped = { ...codexBody, model: "grok-4.6" };
    const out = new BodyProcessor().process(Buffer.from(JSON.stringify(mapped)), rt, false);
    const body = parse(out.body);
    expect(body.reasoning_effort).toBe("high");
    const params = chatToolParams(body, "mcp__codex_app__automation_update");
    expect(params.oneOf).toBeUndefined();
    expect(params.type).toBe("object");
    expect(params.required).toEqual(["mode"]);
    expect(chatToolParams(body, "mcp__codex_app__remove_attachment").oneOf).toBeUndefined();
  });
});

describe("BodyProcessor Grok Claude Code (Anthropic → Chat)", () => {
  function claudeBody(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      model: "grok-4.7",
      max_tokens: 256,
      stream: true,
      messages: [{ role: "user", content: "Reply with exactly: OK" }],
      tools: [
        {
          name: "automation_update",
          description: "automations",
          input_schema: automation.parameters,
        },
      ],
      thinking: { type: "adaptive" },
      output_config: { effort: "max" },
      stop_sequences: ["ZZZ"],
      ...extra,
    };
  }

  it("keeps live streaming, drops stop, maps max to xhigh, and inlines the union on xAI", () => {
    const rt = routing(XAI, "anthropic", "/v1/messages");
    const out = new BodyProcessor().process(Buffer.from(JSON.stringify(claudeBody())), rt, false);
    const body = parse(out.body);
    expect(out.streamRequested).toBe(true);
    expect(body.stream).toBe(true);
    expect(body.stop).toBeUndefined();
    expect(body.reasoning_effort).toBe("xhigh");
    const params = chatToolParams(body, "automation_update");
    expect((params.oneOf as unknown[]).length).toBe(6);
  });

  it("drops hosted web_search on xAI instead of sending it upstream", () => {
    const rt = routing(XAI, "anthropic", "/v1/messages");
    const out = new BodyProcessor().process(
      Buffer.from(
        JSON.stringify(
          claudeBody({
            tools: [
              {
                name: "automation_update",
                input_schema: automation.parameters,
              },
              { type: "web_search_20250305", name: "web_search" },
            ],
          })
        )
      ),
      rt,
      false
    );
    const body = parse(out.body);
    const types = (body.tools as Array<{ type?: string }>).map(t => t.type);
    expect(types).toEqual(["function"]);
    expect(rt.targetPath).toContain("chat/completions");
  });

  it("merges the union on Azure Grok Chat", () => {
    const rt = routing(AZURE_GROK, "anthropic", "/v1/messages");
    const out = new BodyProcessor().process(
      Buffer.from(JSON.stringify(claudeBody({ model: "grok-4.6" }))),
      rt,
      false
    );
    const body = parse(out.body);
    expect(body.reasoning_effort).toBe("xhigh");
    expect(body.stop).toBeUndefined();
    expect(chatToolParams(body, "automation_update").oneOf).toBeUndefined();
  });

  it("routes Azure Grok Claude web_search to Responses and merges tool schemas", () => {
    const rt = routing({ ...AZURE_GROK, providerType: "openai" }, "anthropic", "/v1/messages");
    const out = new BodyProcessor().process(
      Buffer.from(
        JSON.stringify(
          claudeBody({
            model: "grok-4.6",
            tools: [
              {
                name: "automation_update",
                input_schema: automation.parameters,
              },
              { type: "web_search_20250305", name: "web_search" },
            ],
          })
        )
      ),
      rt,
      false
    );
    expect(out.upstreamResponseFormat).toBe("responses");
    expect(rt.targetPath).toBe("/responses");
    const body = parse(out.body);
    expect((body.reasoning as { effort?: string }).effort).toBe("xhigh");
    const tools = body.tools as Array<Record<string, unknown>>;
    const fn = tools.find(t => t.type === "function");
    expect((fn?.parameters as Record<string, unknown>).oneOf).toBeUndefined();
    expect(tools.some(t => t.type === "web_search")).toBe(true);
  });
});

describe("BodyProcessor Grok native Chat", () => {
  it("sanitizes a native Chat request on xAI", () => {
    const rt = routing(XAI, "openai", "/chat/completions");
    const out = new BodyProcessor().process(
      Buffer.from(
        JSON.stringify({
          model: "grok-4.7",
          messages: [{ role: "user", content: "hi" }],
          tools: [
            {
              type: "function",
              function: { name: "automation_update", parameters: automation.parameters },
            },
          ],
          reasoning_effort: "high",
          stop: ["ZZZ"],
        })
      ),
      rt,
      false
    );
    const body = parse(out.body);
    expect(body.reasoning_effort).toBe("high");
    expect(body.stop).toBeUndefined();
    expect((chatToolParams(body, "automation_update").oneOf as unknown[]).length).toBe(6);
  });
});
