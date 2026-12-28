/* eslint-disable @typescript-eslint/naming-convention -- Responses / Chat wire field names */

import { describe, expect, it } from "vitest";
import {
  RESPONSES_TOOL_ALIAS_MAX_LEN,
  aliasForNamespacedTool,
  buildResponsesToolNameAliasMap,
  restoreResponsesToolName,
} from "@/converter/adapters/responses-tool-namespace";
import {
  convertResponsesRequestToChatCompletions,
  extractResponsesEcho,
  mergedResponseShellEcho,
} from "@/converter/adapters/openai-responses-to-chat";
import { convertChatCompletionToResponses } from "@/converter/adapters/openai-chat-to-responses";
import { convertOpenAIRequestToAnthropic } from "@/converter/adapters/openai-chat-to-anthropic-request";
import { convertAnthropicResponseToOpenAI } from "@/converter/adapters/anthropic-to-openai-chat-response";
import type { OpenAIChatCompletionResponse } from "@/converter/adapters/openai-chat-to-anthropic-response";

const LONG_NS = "mcp__codex_apps__codex_document_control";
const LONG_NAME = "_get_document_tool_schemas";

function chatToolCall(name: string, args = "{}"): OpenAIChatCompletionResponse {
  return {
    id: "chatcmpl-1",
    object: "chat.completion",
    created: 1,
    model: "glm",
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          tool_calls: [{ id: "call_1", type: "function", function: { name, arguments: args } }],
        },
        finish_reason: "tool_calls",
      },
    ],
  };
}

describe("buildResponsesToolNameAliasMap", () => {
  it("gives node_repl and cua_repl js tools distinct aliases", () => {
    const aliases = buildResponsesToolNameAliasMap([
      {
        type: "namespace",
        name: "mcp__node_repl",
        tools: [{ type: "function", name: "js" }],
      },
      {
        type: "namespace",
        name: "mcp__cua_repl",
        tools: [{ type: "function", name: "js" }],
      },
    ]);
    expect(aliases.mcp__node_repl__js).toEqual({ namespace: "mcp__node_repl", name: "js" });
    expect(aliases.mcp__cua_repl__js).toEqual({ namespace: "mcp__cua_repl", name: "js" });
  });

  it("keeps over-long aliases within 64 chars and stable across rebuilds", () => {
    const tools = [
      {
        type: "namespace",
        name: LONG_NS,
        tools: [{ type: "function", name: LONG_NAME }],
      },
    ];
    const a = buildResponsesToolNameAliasMap(tools);
    const b = buildResponsesToolNameAliasMap(tools);
    const alias = Object.keys(a)[0];
    expect(alias.length).toBeLessThanOrEqual(RESPONSES_TOOL_ALIAS_MAX_LEN);
    expect(`${LONG_NS}__${LONG_NAME}`.length).toBeGreaterThan(RESPONSES_TOOL_ALIAS_MAX_LEN);
    expect(a).toEqual(b);
    expect(a[alias]).toEqual({ namespace: LONG_NS, name: LONG_NAME });
  });

  it("does not rewrite a top-level tool that already uses the preferred alias", () => {
    const aliases = buildResponsesToolNameAliasMap([
      { type: "function", name: "mcp__node_repl__js" },
      {
        type: "namespace",
        name: "mcp__node_repl",
        tools: [{ type: "function", name: "js" }],
      },
    ]);
    expect(aliases.mcp__node_repl__js).toBeUndefined();
    const hashed = Object.keys(aliases)[0];
    expect(hashed).not.toBe("mcp__node_repl__js");
    expect(hashed.length).toBeLessThanOrEqual(RESPONSES_TOOL_ALIAS_MAX_LEN);
    expect(aliases[hashed]).toEqual({ namespace: "mcp__node_repl", name: "js" });
  });

  it("leaves unnamed namespaces on the bare inner name", () => {
    const aliases = buildResponsesToolNameAliasMap([
      { type: "namespace", tools: [{ type: "function", name: "inner_fn" }] },
    ]);
    expect(aliases).toEqual({});
  });
});

describe("restoreResponsesToolName", () => {
  it("restores from the alias table and passes unknown names through", () => {
    const echo = extractResponsesEcho({
      model: "m",
      tools: [
        {
          type: "namespace",
          name: "mcp__node_repl",
          tools: [{ type: "function", name: "js" }],
        },
      ],
    });
    expect(restoreResponsesToolName("mcp__node_repl__js", echo)).toEqual({
      name: "js",
      namespace: "mcp__node_repl",
    });
    expect(restoreResponsesToolName("mcp__other__tool", echo)).toEqual({
      name: "mcp__other__tool",
    });
    expect(restoreResponsesToolName("js")).toEqual({ name: "js" });
  });
});

describe("Codex namespace tools on Responses to Chat", () => {
  const tools = [
    { type: "function", name: "wait", parameters: { type: "object", properties: {} } },
    {
      type: "namespace",
      name: "mcp__node_repl",
      tools: [
        {
          type: "function",
          name: "js",
          parameters: { type: "object", properties: { code: { type: "string" } } },
        },
      ],
    },
    {
      type: "namespace",
      name: "mcp__cua_repl",
      tools: [
        {
          type: "function",
          name: "js",
          parameters: { type: "object", properties: { code: { type: "string" } } },
        },
      ],
    },
    {
      type: "namespace",
      name: "multi_agent_v1",
      tools: [{ type: "function", name: "spawn_agent", parameters: { type: "object" } }],
    },
  ];

  it("aliases namespace tools, history, and tool_choice to the same names", () => {
    const raw = {
      model: "m",
      tools,
      tool_choice: { type: "function", name: "js", namespace: "mcp__node_repl" },
      input: [
        { type: "message", role: "user", content: "hi" },
        {
          type: "function_call",
          name: "js",
          namespace: "mcp__cua_repl",
          arguments: "{}",
          call_id: "call_hist",
        },
        { type: "function_call_output", call_id: "call_hist", output: "ok" },
      ],
    };
    const { request } = convertResponsesRequestToChatCompletions(raw, "/v1/responses");
    const names = (request.tools ?? []).map(
      t => (t as { function?: { name?: string } }).function?.name
    );
    expect(names).toEqual([
      "wait",
      "mcp__node_repl__js",
      "mcp__cua_repl__js",
      "multi_agent_v1__spawn_agent",
    ]);
    expect(request.tool_choice).toEqual({
      type: "function",
      function: { name: "mcp__node_repl__js" },
    });
    const hist = request.messages.find(m => m.role === "assistant")?.tool_calls?.[0];
    expect(hist?.function.name).toBe("mcp__cua_repl__js");
  });

  it("keeps a colliding top-level tool name and hashes the namespaced alias", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        input: "x",
        tools: [
          { type: "function", name: "mcp__node_repl__js", parameters: {} },
          {
            type: "namespace",
            name: "mcp__node_repl",
            tools: [{ type: "function", name: "js", parameters: {} }],
          },
        ],
      },
      "/v1/responses"
    );
    const names = (request.tools ?? []).map(
      t => (t as { function?: { name?: string } }).function?.name
    );
    expect(names?.[0]).toBe("mcp__node_repl__js");
    expect(names?.[1]).not.toBe("mcp__node_repl__js");
    expect(names?.[1]?.length).toBeLessThanOrEqual(64);
  });

  it("puts the alias table on the echo and keeps it out of the client shell", () => {
    const echo = extractResponsesEcho({ model: "m", tools });
    expect(echo.toolNameAliases?.mcp__node_repl__js).toEqual({
      namespace: "mcp__node_repl",
      name: "js",
    });
    const shell = mergedResponseShellEcho(echo);
    expect(shell).not.toHaveProperty("toolNameAliases");
    const out = convertChatCompletionToResponses(
      chatToolCall("mcp__node_repl__js", '{"code":"1+1"}'),
      "m",
      echo
    );
    expect(JSON.stringify(out)).not.toContain("toolNameAliases");
    expect(out.output[0]).toMatchObject({
      type: "function_call",
      name: "js",
      namespace: "mcp__node_repl",
    });
  });

  it("restores Chat JSON tool calls and leaves names outside the table unchanged", () => {
    const echo = extractResponsesEcho({ model: "m", tools });
    const restored = convertChatCompletionToResponses(chatToolCall("mcp__cua_repl__js"), "m", echo);
    expect(restored.output[0]).toMatchObject({
      type: "function_call",
      name: "js",
      namespace: "mcp__cua_repl",
    });

    const passthrough = convertChatCompletionToResponses(chatToolCall("mcp__node_repl__js"), "m");
    expect(passthrough.output[0]).toMatchObject({
      type: "function_call",
      name: "mcp__node_repl__js",
    });
    expect((passthrough.output[0] as { namespace?: string }).namespace).toBeUndefined();
  });

  it("sends the Chat alias through to an Anthropic upstream and restores the Anthropic reply", () => {
    const raw = {
      model: "m",
      input: "x",
      tools: [
        {
          type: "namespace",
          name: "mcp__node_repl",
          tools: [{ type: "function", name: "js", parameters: { type: "object" } }],
        },
      ],
    };
    const echo = extractResponsesEcho(raw);
    const chat = convertResponsesRequestToChatCompletions(raw, "/v1/responses").request;
    const anthReq = convertOpenAIRequestToAnthropic(chat, "/chat/completions").request;
    expect(anthReq.tools?.[0]).toMatchObject({ name: "mcp__node_repl__js" });

    const chatResp = convertAnthropicResponseToOpenAI(
      {
        id: "msg_1",
        type: "message",
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "toolu_1",
            name: "mcp__node_repl__js",
            input: { code: "1+1" },
          },
        ],
        model: "glm",
        stop_reason: "tool_use",
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0 },
      },
      "glm"
    );
    const out = convertChatCompletionToResponses(chatResp, "glm", echo);
    expect(out.output[0]).toMatchObject({
      type: "function_call",
      name: "js",
      namespace: "mcp__node_repl",
    });
  });

  it("aliases a namespaced custom tool", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        input: "x",
        tools: [
          {
            type: "namespace",
            name: "mcp__node_repl",
            tools: [{ type: "custom", name: "js", description: "Run JS" }],
          },
        ],
      },
      "/v1/responses"
    );
    expect(request.tools?.[0]).toMatchObject({
      type: "function",
      function: { name: "mcp__node_repl__js" },
    });
  });
});

describe("aliasForNamespacedTool", () => {
  it("returns the original name when namespace is missing", () => {
    const aliases = buildResponsesToolNameAliasMap([
      {
        type: "namespace",
        name: "mcp__node_repl",
        tools: [{ type: "function", name: "js" }],
      },
    ]);
    expect(aliasForNamespacedTool(aliases, undefined, "js")).toBe("js");
  });
});
