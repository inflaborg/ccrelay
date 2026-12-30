/**
 * Unit tests for converter/adapters/anthropic-to-openai-chat-request.ts
 *
 * Product Requirements:
 * - Stateless conversion (no external storage for tool_use_id)
 * - Message splitting (tool_result → separate tool messages)
 * - User with tool_result → separate tool messages (role: "tool")
 * - User with text/image → single user message
 * - Assistant → joins text blocks, extracts tool_calls, extracts thinking
 * - System supports both string and array forms
 * - OpenAI compatibility: handles reasoning_effort for Gemini models
 */

import { describe, it, expect } from "vitest";
import {
  convertRequestToOpenAI,
  type AnthropicMessageRequest,
} from "@/converter/adapters/anthropic-to-openai-chat-request";
import {
  normalizeToolsForProvider,
  openaiChatStrictToolsSanitize,
} from "@/converter/platform-transforms";

/* eslint-disable @typescript-eslint/naming-convention -- Testing API formats with snake_case */

describe("converter: anthropic-to-openai-chat-request", () => {
  const basePath = "/v1/messages";

  describe("request conversion - basic messages", () => {
    it("should convert simple user message with text content", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [{ role: "user", content: "Hello, Claude!" }],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.originalPath).toBe(basePath);
      expect(result.newPath).toBe("/chat/completions");
      expect(result.request.model).toBe("claude-3-5-sonnet-20241022");
      expect(result.request.messages).toHaveLength(1);
      expect(result.request.messages[0]).toEqual({
        role: "user",
        content: "Hello, Claude!",
      });
    });

    it("should convert user message with empty content array", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [{ role: "user", content: [] }],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toEqual([{ role: "user", content: "" }]);
    });

    it("should convert system message (string form)", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [{ role: "user" }] as AnthropicMessageRequest["messages"],
        system: "You are a helpful assistant.",
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(2);
      expect(result.request.messages[0]).toEqual({
        role: "system",
        content: "You are a helpful assistant.",
      });
      expect(result.request.messages[1]).toEqual({ role: "user", content: "" });
    });

    it("should convert system message (array form with text blocks)", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [{ role: "user" }] as AnthropicMessageRequest["messages"],
        system: [
          { type: "text", text: "System prompt 1", cache_control: { type: "static" } },
          { type: "text", text: "System prompt 2" },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(2);
      expect(result.request.messages[0]).toEqual({
        role: "system",
        content: [
          { type: "text", text: "System prompt 1", cache_control: { type: "static" } },
          { type: "text", text: "System prompt 2" },
        ],
      });
      expect(result.request.messages[1]).toEqual({ role: "user", content: "" });
    });

    it("should convert assistant message with text content", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [{ role: "assistant", content: "Response text" }],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(1);
      expect(result.request.messages[0]).toEqual({
        role: "assistant",
        content: "Response text",
      });
    });

    it("should convert assistant message with text content array", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "assistant",
            content: [
              { type: "text", text: "First line" },
              { type: "text", text: "Second line" },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(1);
      expect(result.request.messages[0]).toEqual({
        role: "assistant",
        content: "First line\nSecond line",
      });
    });
  });

  describe("request conversion - tool_result blocks", () => {
    it("should split tool_result blocks into separate tool messages", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              { type: "tool_result", tool_use_id: "tool-1", content: { result: "Success" } },
              { type: "tool_result", tool_use_id: "tool-2", content: { result: "Done" } },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      // Should create 2 tool messages
      expect(result.request.messages).toHaveLength(2);
      expect(result.request.messages[0]).toEqual({
        role: "tool",
        content: '{"result":"Success"}',
        tool_call_id: "tool-1",
      });
      expect(result.request.messages[1]).toEqual({
        role: "tool",
        content: '{"result":"Done"}',
        tool_call_id: "tool-2",
      });
    });

    it("should handle tool_result with string content", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: "tool-1", content: "String result" }],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(1);
      expect(result.request.messages[0]).toEqual({
        role: "tool",
        content: "String result",
        tool_call_id: "tool-1",
      });
    });

    it("should mix tool_result and text blocks correctly", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "User query" },
              { type: "tool_result", tool_use_id: "tool-1", content: "Tool output" },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      // Should have 2 messages: tool message + user message with text
      expect(result.request.messages).toHaveLength(2);
      expect(result.request.messages[0]).toEqual({
        role: "tool",
        content: "Tool output",
        tool_call_id: "tool-1",
      });
      expect(result.request.messages[1]).toEqual({
        role: "user",
        content: [{ type: "text", text: "User query" }],
      });
    });
  });

  describe("request conversion - image content", () => {
    it("should convert user message with image source (base64)", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  data: "iVBORw0KGgoAAAANSUhEUgAA",
                  media_type: "image/png",
                },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(1);
      expect(result.request.messages[0]).toEqual({
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: {
              url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA",
            },
            media_type: "image/png",
          },
        ],
      });
    });

    it("should convert user message with image source (url)", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "url",
                  url: "https://example.com/image.png",
                },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(1);
      expect(result.request.messages[0]).toEqual({
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: {
              url: "https://example.com/image.png",
            },
          },
        ],
      });
    });

    it("should preserve cache_control in text blocks", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Query with cache",
                cache_control: { type: "ephemeral" },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages[0]).toEqual({
        role: "user",
        content: [
          {
            type: "text",
            text: "Query with cache",
            cache_control: { type: "ephemeral" },
          },
        ],
      });
    });
  });

  describe("path mapping", () => {
    it("should convert /v1/messages to /chat/completions", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, "/v1/messages");

      expect(result.originalPath).toBe("/v1/messages");
      expect(result.newPath).toBe("/chat/completions");
    });

    it("should not modify path for non-matching paths", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, "/api/status");

      expect(result.originalPath).toBe("/api/status");
      expect(result.newPath).toBe("/api/status");
    });
  });

  describe("special fields - temperature", () => {
    it("should pass through temperature when present", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        temperature: 0.7,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.temperature).toBe(0.7);
    });

    it("should not include temperature when undefined", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.temperature).toBeUndefined();
    });
  });

  describe("special fields - max_tokens", () => {
    it("should pass through max_tokens when present", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 8000,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.max_tokens).toBe(8000);
      expect(result.request.max_completion_tokens).toBeUndefined();
    });

    it("maps max_tokens to max_completion_tokens for gpt-5 models", () => {
      const request: AnthropicMessageRequest = {
        model: "gpt-5-mini",
        max_tokens: 32000,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.max_completion_tokens).toBe(32000);
      expect(result.request.max_tokens).toBeUndefined();
    });

    it("maps max_tokens to max_completion_tokens for gpt-6 series models", () => {
      for (const model of [
        "gpt-6",
        "gpt-6.1-mini",
        "gpt-6.3-astra",
        "gpt-6.4-preview",
        "gpt-7",
        "gpt-10",
      ]) {
        const request: AnthropicMessageRequest = {
          model,
          max_tokens: 32000,
          messages: [],
        };

        const result = convertRequestToOpenAI(request, basePath);

        expect(result.request.max_completion_tokens, model).toBe(32000);
        expect(result.request.max_tokens, model).toBeUndefined();
      }
    });

    it("maps max_tokens to max_completion_tokens for o-series models", () => {
      const request: AnthropicMessageRequest = {
        model: "o3",
        max_tokens: 10000,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.max_completion_tokens).toBe(10000);
      expect(result.request.max_tokens).toBeUndefined();
    });

    it("should not include max_tokens when undefined", () => {
      const request = {
        model: "claude-3-5-sonnet-20241022",
        messages: [],
      } as unknown as AnthropicMessageRequest;

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.max_tokens).toBeUndefined();
    });
  });

  describe("special fields - stream", () => {
    it("should pass through stream=true", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        stream: true,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.stream).toBe(true);
    });

    it("should pass through stream=false", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        stream: false,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.stream).toBe(false);
    });

    it("should not include stream when undefined", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.stream).toBeUndefined();
    });
  });

  describe("tools conversion", () => {
    it("should convert tools array to OpenAI format", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: [
          {
            name: "browser_search",
            description: "Search the web",
            input_schema: {
              query: { type: "string" },
              results: { type: "array", items: { type: "string" } },
            },
          },
          {
            name: "calculator",
            description: "Calculate math expressions",
            input_schema: {
              expression: { type: "string" },
            },
          },
        ],
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tools).toEqual([
        {
          type: "function",
          function: {
            name: "browser_search",
            description: "Search the web",
            parameters: {
              query: { type: "string" },
              results: { type: "array", items: { type: "string" } },
            },
          },
        },
        {
          type: "function",
          function: {
            name: "calculator",
            description: "Calculate math expressions",
            parameters: {
              expression: { type: "string" },
            },
          },
        },
      ]);
    });

    it("should not include tools when undefined", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tools).toBeUndefined();
    });

    it("maps Anthropic server tool definitions to OpenAI-hosted tools (passthrough web_search)", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: [
          {
            type: "web_search_20250305",
            name: "web_search",
            max_uses: 5,
          },
          {
            name: "client_fn",
            description: "client",
            input_schema: { type: "object", properties: {} },
          },
        ],
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tools).toEqual([
        {
          type: "web_search",
          max_uses: 5,
        },
        {
          type: "function",
          function: {
            name: "client_fn",
            description: "client",
            parameters: { type: "object", properties: {} },
          },
        },
      ]);
    });

    it("GLM provider baseUrl passthrough for Anthropic→Chat hosted web_search", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: [
          {
            type: "web_search_20250305",
            name: "web_search",
            max_uses: 5,
          },
          {
            name: "client_fn",
            description: "client",
            input_schema: { type: "object", properties: {} },
          },
        ],
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath, {
        providerBaseUrl: "https://api.z.ai/",
      });

      expect(result.request.tools).toEqual([
        {
          type: "web_search",
          max_uses: 5,
        },
        {
          type: "function",
          function: {
            name: "client_fn",
            description: "client",
            parameters: { type: "object", properties: {} },
          },
        },
      ]);
    });

    it("GLM strictTools drops hosted web_search after Anthropic→Chat conversion", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: [
          {
            type: "web_search_20250305",
            name: "web_search",
            max_uses: 5,
          },
          {
            name: "client_fn",
            description: "client",
            input_schema: { type: "object", properties: {} },
          },
        ],
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath, {
        providerBaseUrl: "https://api.z.ai/",
      });
      const body = { ...result.request } as Record<string, unknown>;
      openaiChatStrictToolsSanitize(body, "https://api.z.ai/", {});

      expect(body.tools).toEqual([
        {
          type: "function",
          function: {
            name: "client_fn",
            description: "client",
            parameters: { type: "object", properties: {} },
          },
        },
      ]);
    });

    it("GLM keeps WebSearch as function tool (no coalesce)", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: [
          {
            name: "WebSearch",
            description: "Search the web",
            input_schema: {
              type: "object",
              properties: { query: { type: "string" } },
            },
          },
          {
            name: "client_fn",
            description: "client",
            input_schema: { type: "object", properties: {} },
          },
        ],
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath, {
        providerBaseUrl: "https://api.z.ai/",
      });

      const { tools } = normalizeToolsForProvider(
        result.request.tools as Record<string, unknown>[],
        "https://api.z.ai/",
        {},
        result.request.tool_choice
      );

      expect(tools).toEqual([
        {
          type: "function",
          function: {
            name: "WebSearch",
            description: "Search the web",
            parameters: {
              type: "object",
              properties: { query: { type: "string" } },
            },
          },
        },
        {
          type: "function",
          function: {
            name: "client_fn",
            description: "client",
            parameters: { type: "object", properties: {} },
          },
        },
      ]);
    });

    it("non-GLM: WebSearch client tool remains an OpenAI function", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: [
          {
            name: "WebSearch",
            description: "Search",
            input_schema: { type: "object", properties: { query: { type: "string" } } },
          },
        ],
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tools).toEqual([
        {
          type: "function",
          function: {
            name: "WebSearch",
            description: "Search",
            parameters: { type: "object", properties: { query: { type: "string" } } },
          },
        },
      ]);
    });

    it("GLM preserves tool_choice when WebSearch stays a function tool", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: [
          {
            name: "WebSearch",
            description: "Search",
            input_schema: { type: "object", properties: {} },
          },
        ],
        tool_choice: { type: "tool", name: "WebSearch" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath, {
        providerBaseUrl: "https://api.z.ai/api/coding/paas/v4",
      });

      const { tools, toolChoice } = normalizeToolsForProvider(
        result.request.tools as Record<string, unknown>[],
        "https://api.z.ai/api/coding/paas/v4",
        {},
        result.request.tool_choice
      );

      expect(toolChoice).toEqual({ type: "function", function: { name: "WebSearch" } });
      expect(tools[0]).toMatchObject({
        type: "function",
        function: { name: "WebSearch" },
      });
    });

    it("maps hosted web_search tool_choice to { type: 'web_search' }, not function", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tool_choice: { type: "tool", name: "web_search" },
        tools: [
          {
            type: "web_search_20250305",
            name: "web_search",
            allowed_domains: [],
            blocked_domains: [],
            max_uses: 8,
          },
        ],
        messages: [{ role: "user", content: "search" }],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tools?.[0]).toMatchObject({ type: "web_search" });
      expect(result.request.tool_choice).toEqual({ type: "web_search" });
    });

    it("preserves tool_choice when only hosted/server tools exist", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tool_choice: { type: "auto" },
        tools: [
          {
            type: "web_search_20250305",
            name: "web_search",
          },
        ],
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tools).toEqual([{ type: "web_search" }]);
      expect(result.request.tool_choice).toBe("auto");
    });

    it("maps code_execution_<version> server tools to Chat code_interpreter", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [],
        tools: [
          {
            type: "code_execution_20250522",
            name: "code_execution",
            storage_limit_mb: 200,
          },
        ],
      };
      const result = convertRequestToOpenAI(request, basePath);
      expect(result.request.tools).toEqual([{ type: "code_interpreter", storage_limit_mb: 200 }]);
    });
  });

  describe("server tool blocks in message history", () => {
    it("should embed server_tool_use and server tool results in assistant content as JSON lines", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "assistant",
            content: [
              { type: "text", text: "Ok." },
              {
                type: "server_tool_use",
                id: "s1",
                name: "web_search",
                input: { q: "a" },
              },
              {
                type: "web_search_tool_result",
                tool_use_id: "s1",
                content: { hits: 1 },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(1);
      const content = result.request.messages[0].content as string;
      expect(content.startsWith("Ok.\n")).toBe(true);
      expect(content).toContain(
        JSON.stringify({
          type: "server_tool_use",
          id: "s1",
          name: "web_search",
          input: { q: "a" },
        })
      );
      expect(content).toContain(
        JSON.stringify({
          type: "web_search_tool_result",
          tool_use_id: "s1",
          content: { hits: 1 },
        })
      );
    });

    it("should add opaque server-tool text parts alongside user multimodal content", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "Refs:" },
              {
                type: "server_tool_use",
                id: "s2",
                name: "web_search",
                input: {},
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages[0].role).toBe("user");
      const parts = result.request.messages[0].content as Array<{ type: string; text?: string }>;
      expect(parts[0]).toEqual({ type: "text", text: "Refs:" });
      expect(parts[1]).toEqual({
        type: "text",
        text: JSON.stringify({
          type: "server_tool_use",
          id: "s2",
          name: "web_search",
          input: {},
        }),
      });
    });
  });

  describe("tool_choice conversion", () => {
    /** OpenAI `tool_choice` is only emitted when at least one client function tool exists. */
    const clientToolForChoice: AnthropicMessageRequest["tools"] = [
      {
        name: "stub_for_tool_choice",
        description: "",
        input_schema: { type: "object", properties: {} },
      },
    ];

    it("should convert { type: 'auto' } to 'auto'", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: clientToolForChoice,
        tool_choice: { type: "auto" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tool_choice).toBe("auto");
    });

    it("should convert { type: 'any' } to 'required'", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: clientToolForChoice,
        tool_choice: { type: "any" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tool_choice).toBe("required");
    });

    it("should convert { type: 'none' } to 'none'", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: clientToolForChoice,
        tool_choice: { type: "none" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tool_choice).toBe("none");
    });

    it("should convert object form {type:'tool', name:'X'} to function format", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        tools: [
          {
            name: "X",
            description: "",
            input_schema: { type: "object", properties: {} },
          },
        ],
        tool_choice: { type: "tool", name: "X" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tool_choice).toEqual({
        type: "function",
        function: { name: "X" },
      });
    });

    it("should not include tool_choice when undefined", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.tool_choice).toBeUndefined();
    });
  });

  describe("stop_sequences conversion", () => {
    it("should convert stop_sequences to stop (array)", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        stop_sequences: ["stop_at_token_100", "stop_at_token_200"],
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.stop).toEqual(["stop_at_token_100", "stop_at_token_200"]);
    });

    it("should not include stop when undefined", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.stop).toBeUndefined();
    });
  });

  describe("thinking -> reasoning_effort conversion", () => {
    it("should add reasoning_effort for non-Gemini models", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 5000 },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("high");
    });

    it("should add reasoning_effort for Gemini models (sanitizer may normalize)", () => {
      const request: AnthropicMessageRequest = {
        model: "gemini-2.0-flash-exp",
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 5000 },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("high");
    });

    it("should default reasoning_effort to medium when budget_tokens is undefined", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        thinking: { type: "enabled" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("medium");
    });

    it("maps adaptive thinking with output_config.effort medium to reasoning_effort medium", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-4-7",
        max_tokens: 4096,
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("medium");
    });

    it("maps adaptive thinking without output_config to reasoning_effort high", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-4-7",
        max_tokens: 4096,
        thinking: { type: "adaptive" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("high");
    });

    it("maps output_config effort max through to reasoning_effort", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-4-7",
        max_tokens: 4096,
        thinking: { type: "adaptive" },
        output_config: { effort: "max" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("max");
    });

    it("maps output_config effort ultracode to reasoning_effort xhigh", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-4-7",
        max_tokens: 4096,
        thinking: { type: "adaptive" },
        output_config: { effort: "ultracode" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("xhigh");
    });

    it("omits reasoning_effort when output_config effort is auto", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-4-7",
        max_tokens: 4096,
        thinking: { type: "adaptive" },
        output_config: { effort: "auto" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBeUndefined();
    });

    it("maps output_config effort xhigh through to reasoning_effort", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-4-7",
        max_tokens: 4096,
        thinking: { type: "adaptive" },
        output_config: { effort: "xhigh" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("xhigh");
    });

    it("does not add reasoning_effort when thinking.type is disabled", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        thinking: { type: "disabled" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBeUndefined();
    });
  });

  describe("assistant message with tool_use blocks", () => {
    it("should extract tool_calls from assistant message", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "assistant",
            content: [
              {
                type: "tool_use",
                id: "toolu_abc123",
                name: "browser_search",
                input: { query: "test" },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(1);
      expect(result.request.messages[0]).toEqual({
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "toolu_abc123",
            type: "function",
            function: {
              name: "browser_search",
              arguments: '{"query":"test"}',
            },
          },
        ],
      });
    });

    it("emits message.thinking with signature for downstream Gemini sanitization", () => {
      const request: AnthropicMessageRequest = {
        model: "gemini-2.0-flash-exp",
        max_tokens: 4096,
        messages: [
          {
            role: "assistant",
            content: [
              {
                type: "thinking",
                signature: "abc123signature",
              } as never,
              {
                type: "tool_use",
                id: "toolu_abc123",
                name: "browser_search",
                input: { query: "test" },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages[0].thinking).toEqual({
        content: "",
        signature: "abc123signature",
      });
      expect(result.request.messages[0].tool_calls).toEqual([
        {
          id: "toolu_abc123",
          type: "function",
          function: {
            name: "browser_search",
            arguments: '{"query":"test"}',
          },
        },
      ]);
    });
  });

  describe("assistant thinking block -> reasoning_content in request", () => {
    it("sets reasoning_content on assistant message with thinking block (no signature)", () => {
      const request: AnthropicMessageRequest = {
        model: "mimo-v2.5-pro",
        max_tokens: 4096,
        messages: [
          {
            role: "assistant",
            content: [
              { type: "thinking", thinking: "Step-by-step reasoning" } as never,
              { type: "text", text: "" },
              {
                type: "tool_use",
                id: "call_abc",
                name: "get_weather",
                input: { city: "Beijing" },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages[0].reasoning_content).toBe("Step-by-step reasoning");
      expect(result.request.messages[0].tool_calls).toHaveLength(1);
    });

    it("sets reasoning_content alongside thinking when signature is present", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "assistant",
            content: [
              {
                type: "thinking",
                thinking: "Signed thinking",
                signature: "sig123",
              } as never,
              { type: "text", text: "Answer" },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages[0].reasoning_content).toBe("Signed thinking");
      expect(result.request.messages[0].thinking).toEqual({
        content: "Signed thinking",
        signature: "sig123",
      });
    });
  });

  describe("special fields - top_p", () => {
    it("should pass through top_p when present", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        top_p: 0.9,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.top_p).toBe(0.9);
    });

    it("should not include top_p when undefined", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.top_p).toBeUndefined();
    });
  });

  describe("thinking budget_tokens to effort level mapping", () => {
    it("should map budget_tokens <= 1024 to low effort", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 512 },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("low");
    });

    it("should map budget_tokens <= 8192 to medium effort", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 4096 },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("medium");
    });

    it("should map budget_tokens > 8192 to high effort", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 10000 },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("high");
    });

    it("should default to medium when budget_tokens is undefined", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        thinking: { type: "enabled" },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("medium");
    });
  });

  describe("Gemini model detection", () => {
    it("should add reasoning_effort for gemini-2.0-flash-exp", () => {
      const request: AnthropicMessageRequest = {
        model: "gemini-2.0-flash-exp",
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 5000 },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("high");
    });

    it("should add reasoning_effort for GEMINI-2.0-flash (uppercase)", () => {
      const request: AnthropicMessageRequest = {
        model: "GEMINI-2.0-flash",
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 5000 },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("high");
    });

    it("should add reasoning_effort for gemini-pro", () => {
      const request: AnthropicMessageRequest = {
        model: "gemini-pro",
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 5000 },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("high");
    });

    it("should add reasoning_effort for non-Gemini models", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        thinking: { type: "enabled", budget_tokens: 5000 },
        messages: [],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.reasoning_effort).toBe("high");
    });
  });

  describe("image source conversion edge cases", () => {
    it("should handle image with missing media_type", () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment -- testing edge case with incomplete data
      // @ts-ignore -- intentionally testing with missing media_type in source
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64" as const,
                  data: "iVBORw0KGgoAAAANSUhEUgAA",
                },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      // Incomplete base64 (missing media_type) → empty URL, no invalid data: URL
      expect(result.request.messages[0]).toEqual({
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: {
              url: "",
            },
          },
        ],
      });
    });

    it("should handle image with missing data in base64 type", () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment -- testing edge case with incomplete data
      // @ts-ignore -- intentionally testing with missing data in source
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64" as const,
                  media_type: "image/png",
                },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages[0]).toEqual({
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: {
              url: "",
            },
          },
        ],
      });
    });

    it("should handle malformed image source gracefully", () => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment -- testing edge case with incomplete source
      // @ts-ignore -- intentionally testing with missing url in source
      const request: AnthropicMessageRequest = {
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "url" as const,
                  // Missing url property
                },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages[0]).toEqual({
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: {
              url: "",
            },
          },
        ],
      });
    });
  });

  describe("inline system / developer fold", () => {
    it("folds plan-mode system into the preceding tool result, before Explore agents", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-5",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: "call_O5zMnTCPBZ3t35vVpy9eWE8n",
                content:
                  "Entered plan mode. You should now focus on exploring the codebase and designing an implementation approach.",
              },
            ],
          },
          {
            role: "system",
            content:
              "Plan mode is active. The user indicated that they do not want you to execute yet.",
          },
          {
            role: "assistant",
            content: [
              {
                type: "tool_use",
                id: "call_a1",
                name: "Agent",
                input: { description: "one" },
              },
              {
                type: "tool_use",
                id: "call_a2",
                name: "Agent",
                input: { description: "two" },
              },
              {
                type: "tool_use",
                id: "call_a3",
                name: "Agent",
                input: { description: "three" },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);
      const roles = result.request.messages.map(m => m.role);

      expect(roles).toEqual(["tool", "assistant"]);
      expect(result.request.messages[0]).toEqual({
        role: "tool",
        tool_call_id: "call_O5zMnTCPBZ3t35vVpy9eWE8n",
        content:
          "Entered plan mode. You should now focus on exploring the codebase and designing an implementation approach.\n\n<system-reminder>\nPlan mode is active. The user indicated that they do not want you to execute yet.\n</system-reminder>",
      });
      expect(result.request.messages[1].tool_calls).toHaveLength(3);
    });

    it("folds array-form system with cache_control into the preceding tool, not assistant", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-5",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "tool_result",
                tool_use_id: "call_exit",
                content: "User has approved your plan. You can now start coding.",
              },
            ],
          },
          {
            role: "system",
            content: [
              {
                type: "text",
                text: "## Exited Plan Mode\n\nYou have exited plan mode.",
                cache_control: { type: "ephemeral" },
              },
            ],
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(1);
      expect(result.request.messages[0].role).toBe("tool");
      expect(result.request.messages[0].content).toBe(
        "User has approved your plan. You can now start coding.\n\n<system-reminder>\n## Exited Plan Mode\n\nYou have exited plan mode.\n</system-reminder>"
      );
    });

    it("appends inline system to the preceding user text message", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-5",
        max_tokens: 4096,
        messages: [
          { role: "user", content: "解读一下项目" },
          {
            role: "system",
            content: "Available agent types for the Agent tool:\n- Explore",
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toEqual([
        {
          role: "user",
          content:
            "解读一下项目\n\n<system-reminder>\nAvailable agent types for the Agent tool:\n- Explore\n</system-reminder>",
        },
      ]);
    });

    it("appends inline system as a text part when the preceding user has array content", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-5",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [{ type: "text", text: "hello" }],
          },
          { role: "system", content: "reminder" },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toEqual([
        {
          role: "user",
          content: [
            { type: "text", text: "hello" },
            {
              type: "text",
              text: "<system-reminder>\nreminder\n</system-reminder>",
            },
          ],
        },
      ]);
    });

    it("inserts a synthetic user after assistant instead of merging into assistant", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-5",
        max_tokens: 4096,
        messages: [
          { role: "assistant", content: "I will look around." },
          { role: "system", content: "Stay in read-only mode." },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toEqual([
        { role: "assistant", content: "I will look around." },
        {
          role: "user",
          content: "<system-reminder>\nStay in read-only mode.\n</system-reminder>",
        },
      ]);
    });

    it("appends consecutive system messages onto the same previous user/tool", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-5",
        max_tokens: 4096,
        messages: [
          { role: "user", content: "continue" },
          { role: "system", content: "Plan mode is active." },
          { role: "developer", content: "The TodoWrite tool hasn't been used recently." },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toEqual([
        {
          role: "user",
          content:
            "continue\n\n<system-reminder>\nPlan mode is active.\n</system-reminder>\n\n<system-reminder>\nThe TodoWrite tool hasn't been used recently.\n</system-reminder>",
        },
      ]);
    });

    it("keeps top-level system as messages[0] and does not hoist inline reminders into it", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-5",
        max_tokens: 4096,
        system: "You are Claude Code.",
        messages: [
          { role: "user", content: "hi" },
          { role: "system", content: "Plan mode is active." },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toHaveLength(2);
      expect(result.request.messages[0]).toEqual({
        role: "system",
        content: "You are Claude Code.",
      });
      expect(result.request.messages[1]).toEqual({
        role: "user",
        content: "hi\n\n<system-reminder>\nPlan mode is active.\n</system-reminder>",
      });
    });

    it("does not double-wrap content that already has system-reminder tags", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-5",
        max_tokens: 4096,
        messages: [
          { role: "user", content: "hi" },
          {
            role: "system",
            content: "<system-reminder>\nAlready wrapped.\n</system-reminder>",
          },
        ],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages[0].content).toBe(
        "hi\n\n<system-reminder>\nAlready wrapped.\n</system-reminder>"
      );
    });

    it("emits a synthetic user when inline system is the first message", () => {
      const request: AnthropicMessageRequest = {
        model: "claude-opus-5",
        max_tokens: 4096,
        messages: [{ role: "system", content: "Only reminder." }],
      };

      const result = convertRequestToOpenAI(request, basePath);

      expect(result.request.messages).toEqual([
        {
          role: "user",
          content: "<system-reminder>\nOnly reminder.\n</system-reminder>",
        },
      ]);
    });
  });
});
