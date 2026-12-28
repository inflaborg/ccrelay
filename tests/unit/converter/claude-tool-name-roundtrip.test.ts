/**
 * Claude Code / Claude Desktop tool names must round-trip unchanged.
 * Names such as `mcp__node_repl__js` look like Codex namespace aliases and
 * must not be rewritten or given a Responses `namespace` field.
 */

/* eslint-disable @typescript-eslint/naming-convention -- Anthropic / OpenAI wire field names */

import { describe, expect, it } from "vitest";
import { convertRequestToOpenAI } from "@/converter/adapters/anthropic-to-openai-chat-request";
import { convertResponseToAnthropic } from "@/converter/adapters/openai-chat-to-anthropic-response";
import { convertOpenAIMessageRequestToResponsesRequest } from "@/converter/adapters/openai-chat-to-responses-request";
import { convertResponsesApiJsonToAnthropicMessageResponse } from "@/converter/adapters/openai-responses-to-anthropic-response";
import {
  createOpenAIChatToAnthropicSseState,
  flushOpenAIChatToAnthropicSse,
  processOpenAIChatSseChunkToAnthropic,
} from "@/converter/streaming/openai-chat-sse-to-anthropic";
import { BodyProcessor } from "@/server/request/bodyProcessor";
import type { RoutingContext } from "@/server/request/context";
import type { Provider } from "@/types";

const MCP_TOOL = "mcp__node_repl__js";

function anthropicToolRequest() {
  return {
    model: "claude-sonnet",
    max_tokens: 256,
    messages: [
      { role: "user" as const, content: "run it" },
      {
        role: "assistant" as const,
        content: [
          {
            type: "tool_use" as const,
            id: "toolu_1",
            name: MCP_TOOL,
            input: { code: "1+1" },
          },
        ],
      },
      {
        role: "user" as const,
        content: [{ type: "tool_result" as const, tool_use_id: "toolu_1", content: "2" }],
      },
    ],
    tools: [
      {
        name: MCP_TOOL,
        description: "Run JS",
        input_schema: { type: "object", properties: { code: { type: "string" } } },
      },
    ],
    tool_choice: { type: "tool" as const, name: MCP_TOOL },
  };
}

function provider(providerType: Provider["providerType"], baseUrl: string): Provider {
  return { id: "p", name: "P", baseUrl, mode: "inject", providerType, apiKey: "k" };
}

function anthropicRouting(p: Provider): RoutingContext {
  return {
    blocked: false,
    method: "POST",
    path: "/v1/messages",
    provider: p,
    clientHeaders: {},
    headers: {},
    targetUrl: `${p.baseUrl}/v1/messages`,
    targetPath: "/v1/messages",
    targetQuery: "",
    isRouted: true,
    isOpenAIProvider: p.providerType !== "anthropic",
    clientSurface: "anthropic",
  };
}

function parseSse(raw: string[]): Array<{ event: string; data: Record<string, unknown> }> {
  const out: Array<{ event: string; data: Record<string, unknown> }> = [];
  for (const block of raw.join("").split("\n\n")) {
    if (!block.trim()) {
      continue;
    }
    const lines = block.split("\n");
    const ev = lines.find(l => l.startsWith("event: "))?.slice(7) ?? "";
    const data = lines.find(l => l.startsWith("data: "))?.slice(6) ?? "{}";
    out.push({ event: ev, data: JSON.parse(data) as Record<string, unknown> });
  }
  return out;
}

describe("Claude tool names stay unchanged", () => {
  it("keeps mcp-style names on Claude to openai_chat request, history, and tool_choice", () => {
    const result = convertRequestToOpenAI(anthropicToolRequest(), "/v1/messages");
    expect(result.request.tools?.[0]).toMatchObject({
      type: "function",
      function: { name: MCP_TOOL },
    });
    expect(result.request.tool_choice).toEqual({
      type: "function",
      function: { name: MCP_TOOL },
    });
    const assistant = result.request.messages.find(m => m.role === "assistant");
    expect(assistant?.tool_calls?.[0]?.function.name).toBe(MCP_TOOL);
    expect(JSON.stringify(result.request)).not.toContain('"namespace"');
  });

  it("keeps mcp-style names on Claude to openai_chat JSON and SSE responses", () => {
    const chat = {
      id: "chatcmpl-1",
      object: "chat.completion" as const,
      created: 1,
      model: "glm",
      choices: [
        {
          index: 0,
          message: {
            role: "assistant" as const,
            tool_calls: [
              {
                id: "call_1",
                type: "function" as const,
                function: { name: MCP_TOOL, arguments: '{"code":"1+1"}' },
              },
            ],
          },
          finish_reason: "tool_calls" as const,
        },
      ],
    };
    const anth = convertResponseToAnthropic(chat, "claude-sonnet");
    const toolUse = anth.content.find(b => b.type === "tool_use");
    expect(toolUse).toMatchObject({ type: "tool_use", name: MCP_TOOL });
    expect(JSON.stringify(anth)).not.toContain('"namespace"');

    const state = createOpenAIChatToAnthropicSseState("claude-sonnet");
    const events = parseSse([
      ...processOpenAIChatSseChunkToAnthropic(
        state,
        JSON.stringify({
          id: "chatcmpl-1",
          object: "chat.completion.chunk",
          model: "glm",
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call_1",
                    type: "function",
                    function: { name: MCP_TOOL, arguments: '{"code":"1+1"}' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        })
      ),
      ...processOpenAIChatSseChunkToAnthropic(
        state,
        JSON.stringify({
          id: "chatcmpl-1",
          object: "chat.completion.chunk",
          model: "glm",
          choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
        })
      ),
      ...flushOpenAIChatToAnthropicSse(state),
    ]);
    const start = events.find(
      e =>
        e.event === "content_block_start" &&
        (e.data.content_block as { type?: string } | undefined)?.type === "tool_use"
    );
    expect(start?.data.content_block).toMatchObject({ type: "tool_use", name: MCP_TOOL });
    expect(JSON.stringify(events)).not.toContain('"namespace"');
  });

  it("keeps mcp-style names when Claude Chat is upgraded to Responses", () => {
    const chat = convertRequestToOpenAI(anthropicToolRequest(), "/v1/messages").request;
    const upgraded = convertOpenAIMessageRequestToResponsesRequest(chat);
    const tools = upgraded.request.tools as Array<{ name?: string; namespace?: string }>;
    expect(tools[0]?.name).toBe(MCP_TOOL);
    expect(tools[0]?.namespace).toBeUndefined();
    const input = upgraded.request.input as Array<{
      type?: string;
      name?: string;
      namespace?: string;
    }>;
    const call = input.find(i => i.type === "function_call");
    expect(call?.name).toBe(MCP_TOOL);
    expect(call?.namespace).toBeUndefined();

    const anth = convertResponsesApiJsonToAnthropicMessageResponse(
      {
        object: "response",
        output: [
          {
            type: "function_call",
            name: MCP_TOOL,
            arguments: '{"code":"1+1"}',
            call_id: "call_1",
          },
        ],
      },
      "claude-sonnet"
    );
    expect(anth.content.find(b => b.type === "tool_use")).toMatchObject({
      type: "tool_use",
      name: MCP_TOOL,
    });
    expect(JSON.stringify(anth)).not.toContain('"namespace"');
  });

  it("leaves Claude to anthropic provider tool names unchanged", () => {
    const routing = anthropicRouting(provider("anthropic", "https://api.anthropic.com"));
    const body = Buffer.from(JSON.stringify(anthropicToolRequest()), "utf-8");
    const out = new BodyProcessor().process(body, routing, false);
    const parsed = JSON.parse(out.body.toString("utf-8")) as {
      tools?: Array<{ name?: string }>;
      messages?: Array<{ content?: Array<{ type?: string; name?: string }> }>;
    };
    expect(parsed.tools?.[0]?.name).toBe(MCP_TOOL);
    const toolUse = parsed.messages
      ?.flatMap(m => (Array.isArray(m.content) ? m.content : []))
      .find(b => b.type === "tool_use");
    expect(toolUse?.name).toBe(MCP_TOOL);
    expect(JSON.stringify(parsed)).not.toContain('"namespace"');
  });

  it("keeps mcp-style names through BodyProcessor Claude to openai_chat", () => {
    const routing = anthropicRouting(provider("openai_chat", "https://api.deepseek.com/v1"));
    const body = Buffer.from(JSON.stringify({ ...anthropicToolRequest(), stream: false }), "utf-8");
    const out = new BodyProcessor().process(body, routing, false);
    const parsed = JSON.parse(out.body.toString("utf-8")) as {
      tools?: Array<{ function?: { name?: string } }>;
      messages?: Array<{ tool_calls?: Array<{ function?: { name?: string } }> }>;
    };
    expect(parsed.tools?.[0]?.function?.name).toBe(MCP_TOOL);
    const hist = parsed.messages?.flatMap(m => m.tool_calls ?? []) ?? [];
    expect(hist[0]?.function?.name).toBe(MCP_TOOL);
    expect(JSON.stringify(parsed)).not.toContain('"namespace"');
  });
});
