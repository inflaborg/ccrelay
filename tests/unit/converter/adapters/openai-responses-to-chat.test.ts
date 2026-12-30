/* eslint-disable @typescript-eslint/naming-convention */
import { describe, it, expect } from "vitest";
import {
  convertResponsesRequestToChatCompletions,
  isOpenAIResponsesRequest,
  extractResponsesEcho,
  extractFunctionToolsForEcho,
  collectResponsesToolsRaw,
} from "@/converter/adapters/openai-responses-to-chat";
import {
  azureChatSanitize,
  normalizeToolsForProvider,
  openaiChatStrictToolsSanitize,
} from "@/converter/platform-transforms";

describe("isOpenAIResponsesRequest", () => {
  it("is true for input string", () => {
    expect(isOpenAIResponsesRequest({ model: "gpt-4o", input: "hi" })).toBe(true);
  });

  it("is true for input array", () => {
    expect(
      isOpenAIResponsesRequest({
        model: "gpt-4o",
        input: [{ type: "message", role: "user", content: "x" }],
      })
    ).toBe(true);
  });

  it("is false for chat completions messages", () => {
    expect(
      isOpenAIResponsesRequest({
        model: "gpt-4o",
        messages: [{ role: "user", content: "hi" }],
      })
    ).toBe(false);
  });
});

describe("convertResponsesRequestToChatCompletions", () => {
  it("maps max_output_tokens to max_completion_tokens for gpt-5", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "gpt-5",
        input: "hi",
        max_output_tokens: 500,
      },
      "/v1/responses"
    );
    expect(request.max_completion_tokens).toBe(500);
    expect(request.max_tokens).toBeUndefined();
  });

  it("maps max_output_tokens to max_tokens for gpt-4o", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "gpt-4o",
        input: "hi",
        max_output_tokens: 300,
      },
      "/v1/responses"
    );
    expect(request.max_tokens).toBe(300);
    expect(request.max_completion_tokens).toBeUndefined();
  });

  it("maps simple string input to user message", () => {
    const { request, newPath } = convertResponsesRequestToChatCompletions(
      { model: "gpt-4o", input: "Hello" },
      "/v1/responses"
    );
    expect(newPath).toBe("/chat/completions");
    expect(request.model).toBe("gpt-4o");
    expect(request.messages).toEqual([{ role: "user", content: "Hello" }]);
  });

  it("adds system from instructions", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      { model: "m", input: "q", instructions: "You are helpful." },
      "/v1/responses"
    );
    expect(request.messages[0]).toEqual({ role: "system", content: "You are helpful." });
    expect(request.messages[1]).toEqual({ role: "user", content: "q" });
  });

  it("maps tool_choice 'required' to OpenAI 'required' for downstream O-to-A", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      // OpenAI Responses API uses snake_case fields
      { model: "m", input: "x", tool_choice: "required" },
      "/v1/responses"
    );
    expect(request.tool_choice).toBe("required");
  });

  it("merges consecutive parallel function_call input items into one assistant message", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "gpt-4o",
        input: [
          { type: "function_call", name: "list_a", arguments: "{}", call_id: "call_a" },
          { type: "function_call", name: "list_b", arguments: "{}", call_id: "call_b" },
          { type: "function_call_output", call_id: "call_a", output: "[]" },
          { type: "function_call_output", call_id: "call_b", output: "[]" },
        ],
      },
      "/v1/responses"
    );
    const assistants = request.messages.filter(m => m.role === "assistant");
    expect(assistants).toHaveLength(1);
    expect(assistants[0].tool_calls).toHaveLength(2);
    expect(assistants[0].tool_calls?.[0].function.name).toBe("list_a");
    expect(assistants[0].tool_calls?.[1].function.name).toBe("list_b");
    const tools = request.messages.filter(m => m.role === "tool");
    expect(tools).toHaveLength(2);
    expect(tools[0].tool_call_id).toBe("call_a");
    expect(tools[1].tool_call_id).toBe("call_b");
  });

  it("repairs truncated function_call arguments for upstream prefill", () => {
    const truncated = '{"target_file":"/Users/dzhsurf/Documents/code';
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "gpt-4o",
        input: [
          {
            type: "function_call",
            name: "Read",
            arguments: truncated,
            call_id: "call_x",
          },
        ],
      },
      "/v1/responses"
    );
    const tc = request.messages.find(m => m.role === "assistant")?.tool_calls?.[0];
    expect(JSON.parse(tc!.function.arguments)).toEqual({ raw: truncated });
  });

  it("does not merge function_call after a tool message (new assistant turn)", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "gpt-4o",
        input: [
          { type: "function_call", name: "first", arguments: "{}", call_id: "c1" },
          { type: "function_call_output", call_id: "c1", output: "done" },
          { type: "function_call", name: "second", arguments: "{}", call_id: "c2" },
        ],
      },
      "/v1/responses"
    );
    const assistants = request.messages.filter(m => m.role === "assistant");
    expect(assistants).toHaveLength(2);
    expect(assistants[0].tool_calls).toHaveLength(1);
    expect(assistants[1].tool_calls).toHaveLength(1);
  });

  it("expands namespace tools with nested function tools", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        input: "x",
        tools: [
          {
            type: "namespace",
            name: "ns",
            tools: [
              {
                type: "function",
                name: "inner_tool",
                description: "d",
                parameters: { type: "object", properties: {} },
              },
            ],
          },
        ],
      },
      "/v1/responses"
    );
    expect(request.tools).toEqual([
      {
        type: "function",
        function: {
          name: "ns__inner_tool",
          description: "d",
          parameters: { type: "object", properties: {} },
        },
      },
    ]);
  });

  it("copies Responses hosted tools into Chat tools (passthrough: no nested web_search envelope)", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        input: "x",
        tools: [{ type: "web_search", search_context_size: "medium" }],
      },
      "/v1/responses"
    );
    expect(request.tools).toEqual([{ type: "web_search", search_context_size: "medium" }]);
  });

  it("platform-transforms passthrough for GLM Responses-hosted web_search", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        input: "x",
        tools: [{ type: "web_search", search_context_size: "medium" }],
      },
      "/v1/responses"
    );
    const { tools } = normalizeToolsForProvider(
      request.tools as Record<string, unknown>[],
      "https://api.z.ai/v1",
      {},
      request.tool_choice
    );
    expect(tools).toEqual([{ type: "web_search", search_context_size: "medium" }]);
  });

  it("copies nested hosted tools from namespace bundles", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        input: "x",
        tools: [
          {
            type: "namespace",
            name: "ns",
            tools: [
              {
                type: "function",
                name: "fn",
                description: "d",
                parameters: { type: "object", properties: {} },
              },
              { type: "mcp", connector_id: "c" },
            ],
          },
        ],
      },
      "/v1/responses"
    );
    expect(request.tools).toHaveLength(2);
    expect(request.tools?.[0]).toMatchObject({ type: "function", function: { name: "ns__fn" } });
    expect(request.tools?.[1]).toEqual({ type: "mcp", connector_id: "c" });
  });

  it("maps Responses reasoning to chat reasoning_effort", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "gpt-5",
        input: "hi",
        reasoning: { effort: "medium", summary: "auto" },
      },
      "/v1/responses"
    );
    expect(request.reasoning_effort).toBe("medium");
    expect("reasoning" in request).toBe(false);
  });

  it("collects tools from input additional_tools (Codex) and does not emit empty developer", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        input: [
          {
            type: "additional_tools",
            role: "developer",
            tools: [
              {
                type: "custom",
                name: "exec",
                description: "Run JS",
                format: { type: "grammar", syntax: "lark", definition: "start: SOURCE" },
              },
              {
                type: "function",
                name: "wait",
                description: "Wait on exec cell",
                parameters: {
                  type: "object",
                  properties: { cell_id: { type: "string" } },
                  required: ["cell_id"],
                },
              },
              {
                type: "namespace",
                name: "collaboration",
                tools: [
                  {
                    type: "function",
                    name: "spawn_agent",
                    description: "Spawn agent",
                    parameters: {
                      type: "object",
                      properties: {
                        task_name: { type: "string" },
                        message: { type: "string" },
                      },
                      required: ["task_name", "message"],
                    },
                  },
                ],
              },
            ],
          },
          {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "list dirs" }],
          },
        ],
      },
      "/v1/responses"
    );

    expect(request.messages.every(m => m.content !== "")).toBe(true);
    expect(request.messages.find(m => m.role === "developer")).toBeUndefined();
    expect(request.messages).toEqual([{ role: "user", content: "list dirs" }]);

    expect(request.tools).toHaveLength(3);
    expect(request.tools?.[0]).toMatchObject({
      type: "function",
      function: { name: "exec" },
    });
    expect(request.tools?.[1]).toMatchObject({
      type: "function",
      function: { name: "wait" },
    });
    expect(request.tools?.[2]).toMatchObject({
      type: "function",
      function: { name: "collaboration__spawn_agent" },
    });
  });

  it("merges top-level tools with additional_tools from input", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        tools: [
          {
            type: "function",
            name: "top_fn",
            parameters: { type: "object", properties: {} },
          },
        ],
        input: [
          {
            type: "additional_tools",
            role: "developer",
            tools: [
              {
                type: "function",
                name: "extra_fn",
                parameters: { type: "object", properties: {} },
              },
            ],
          },
          { type: "message", role: "user", content: "hi" },
        ],
      },
      "/v1/responses"
    );
    expect(request.tools?.map(t => (t as { function?: { name?: string } }).function?.name)).toEqual(
      ["top_fn", "extra_fn"]
    );
  });

  it("maps assistant output_text history into chat message content", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        input: [
          {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "hi" }],
          },
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "hello from history" }],
          },
          {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "again" }],
          },
        ],
      },
      "/v1/responses"
    );
    expect(request.messages).toEqual([
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello from history" },
      { role: "user", content: "again" },
    ]);
  });

  it("maps developer messages to system and preserves input_image as image_url", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "m",
        input: [
          {
            type: "message",
            role: "developer",
            content: [{ type: "input_text", text: "You are Codex." }],
          },
          {
            type: "message",
            role: "user",
            content: [
              { type: "input_text", text: "what is this" },
              {
                type: "input_image",
                image_url: "data:image/png;base64,abc",
              },
            ],
          },
        ],
      },
      "/v1/responses"
    );
    expect(request.messages).toEqual([
      { role: "system", content: "You are Codex." },
      {
        role: "user",
        content: [
          { type: "text", text: "what is this" },
          { type: "image_url", image_url: { url: "data:image/png;base64,abc" } },
        ],
      },
    ]);
  });

  it("shims additional_tools custom entries for GLM strictTools", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "glm-5.2",
        input: [
          {
            type: "additional_tools",
            role: "developer",
            tools: [
              {
                type: "custom",
                name: "exec",
                description: "Run JS",
                format: { type: "grammar", syntax: "lark", definition: "start: SOURCE" },
              },
            ],
          },
          { type: "message", role: "user", content: "run" },
        ],
      },
      "/v1/responses"
    );
    const body = { ...request } as unknown as Record<string, unknown>;
    openaiChatStrictToolsSanitize(body, "https://api.z.ai/v1", {});
    const tools = body.tools as Record<string, unknown>[];
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({
      type: "function",
      function: {
        name: "exec",
        parameters: {
          type: "object",
          properties: {
            input: {
              type: "string",
              description: "Freeform tool input.",
            },
          },
          required: ["input"],
        },
      },
    });
    const fn = tools[0].function as { description?: string };
    expect(fn.description).toContain("Run JS");
  });

  it("shims additional_tools custom entries for Azure OpenAI strictTools", () => {
    const { request } = convertResponsesRequestToChatCompletions(
      {
        model: "gpt-5",
        input: [
          {
            type: "additional_tools",
            role: "developer",
            tools: [
              {
                type: "custom",
                name: "exec",
                description: "Run JS",
                format: { type: "grammar", syntax: "lark", definition: "start: SOURCE" },
              },
              {
                type: "function",
                name: "wait",
                description: "Wait on exec",
                parameters: {
                  type: "object",
                  properties: { cell_id: { type: "string" } },
                  required: ["cell_id"],
                },
              },
            ],
          },
          {
            type: "message",
            role: "developer",
            content: [{ type: "input_text", text: "You are Codex." }],
          },
          { type: "message", role: "user", content: "run" },
        ],
      },
      "/v1/responses"
    );
    const body = { ...request } as unknown as Record<string, unknown>;
    openaiChatStrictToolsSanitize(
      body,
      "https://example.cognitiveservices.azure.com/openai/v1",
      {}
    );
    azureChatSanitize(body);

    const messages = body.messages as { role: string; content: string }[];
    expect(messages.map(m => m.role)).toEqual(["system", "user"]);
    expect(messages[0].content).toBe("You are Codex.");

    const tools = body.tools as Record<string, unknown>[];
    expect(tools).toHaveLength(2);
    expect(tools[0]).toMatchObject({
      type: "function",
      function: { name: "exec" },
    });
    expect(tools[1]).toMatchObject({
      type: "function",
      function: { name: "wait" },
    });
  });
});

describe("collectResponsesToolsRaw", () => {
  it("merges top-level and additional_tools", () => {
    const got = collectResponsesToolsRaw({
      tools: [{ type: "function", name: "a" }],
      input: [
        {
          type: "additional_tools",
          tools: [{ type: "function", name: "b" }],
        },
      ],
    });
    expect(got).toHaveLength(2);
    expect((got[0] as { name?: string }).name).toBe("a");
    expect((got[1] as { name?: string }).name).toBe("b");
  });
});

describe("extractFunctionToolsForEcho", () => {
  it("keeps top-level type=function tools and hosted tools", () => {
    const raw = [
      { type: "function", name: "my_tool", parameters: {} },
      { type: "web_search" },
      { type: "mcp", connector_id: "x" },
    ];
    const got = extractFunctionToolsForEcho(raw);
    expect(got).toHaveLength(3);
    expect((got[0] as { name?: string }).name).toBe("my_tool");
    expect((got[1] as { type?: string }).type).toBe("web_search");
    expect((got[2] as { type?: string }).type).toBe("mcp");
  });

  it("expands namespace bundle inner tools (function + hosted)", () => {
    const raw = [
      {
        type: "namespace",
        tools: [
          { type: "function", name: "inner_fn", parameters: { type: "object" } },
          { type: "web_search" },
        ],
      },
    ];
    const got = extractFunctionToolsForEcho(raw);
    expect(got).toHaveLength(2);
    expect((got[0] as { name?: string }).name).toBe("inner_fn");
    expect((got[1] as { type?: string }).type).toBe("web_search");
  });
});

describe("extractResponsesEcho", () => {
  it("echoes reasoning, parallel_tool_calls, metadata, instructions", () => {
    const echo = extractResponsesEcho({
      model: "gpt-5",
      tools: [{ type: "function", name: "x", parameters: {} }],
      parallel_tool_calls: false,
      reasoning: { effort: "low", summary: "auto" },
      instructions: "be brief",
      metadata: { foo: "bar" },
      truncation: "auto",
      store: false,
      tool_choice: { type: "auto" },
    });
    expect(echo.tools).toHaveLength(1);
    expect(echo.parallel_tool_calls).toBe(false);
    expect(echo.reasoning).toEqual({ effort: "low", summary: "auto" });
    expect(echo.instructions).toBe("be brief");
    expect(echo.metadata).toEqual({ foo: "bar" });
    expect(echo.truncation).toBe("auto");
    expect(echo.store).toBe(false);
    expect(echo.tool_choice).toEqual({ type: "auto" });
  });

  it("echoes tools from input additional_tools when top-level tools are absent", () => {
    const echo = extractResponsesEcho({
      model: "m",
      input: [
        {
          type: "additional_tools",
          role: "developer",
          tools: [
            { type: "function", name: "wait", parameters: {} },
            {
              type: "namespace",
              name: "collaboration",
              tools: [{ type: "function", name: "spawn_agent", parameters: {} }],
            },
            { type: "custom", name: "exec" },
          ],
        },
      ],
    });
    expect(echo.tools).toHaveLength(3);
    expect((echo.tools[0] as { name?: string }).name).toBe("wait");
    expect((echo.tools[1] as { name?: string }).name).toBe("spawn_agent");
    expect((echo.tools[2] as { type?: string; name?: string }).name).toBe("exec");
  });
});
