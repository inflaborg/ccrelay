/* eslint-disable @typescript-eslint/naming-convention -- wire formats */
import { describe, expect, it } from "vitest";
import { analyzeLogRequest } from "../../../web/src/features/logs/requestAnalysis";
import {
  parseRequestMarkdownAnalysis,
  parseToolsMarkdown,
  reconstructResponseStructuredJson,
} from "../../../web/src/features/logs/log-analysis";

describe("log request analysis", () => {
  it("renders a Responses history in order without exposing encrypted reasoning or image bytes", () => {
    const { markdown, tools } = analyzeLogRequest(
      JSON.stringify({
        instructions: "Be brief",
        input: [
          {
            type: "message",
            role: "developer",
            content: [{ type: "input_text", text: "Check weather" }],
          },
          {
            role: "user",
            content: [
              { type: "input_text", text: "Seattle?" },
              { type: "input_image", image_url: "data:image/png;base64,private" },
            ],
          },
          { type: "reasoning", encrypted_content: "opaque", summary: [] },
          {
            type: "function_call",
            name: "forecast",
            call_id: "abc",
            arguments: '{"city":"Seattle"}',
          },
          {
            type: "function_call_output",
            call_id: "abc",
            output: [
              { type: "input_text", text: "sunny" },
              { type: "input_image", image_url: "private" },
            ],
          },
          { type: "web_search_call", action: { type: "search", query: "more" } },
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "Clear skies" }],
          },
        ],
        tools: [
          { type: "function", name: "forecast", parameters: { type: "object" } },
          { type: "namespace", name: "local", tools: [{ type: "function", name: "check" }] },
          { type: "web_search" },
        ],
      })
    );
    expect(markdown.match(/^### .+$/gm)).toEqual([
      "### Instructions",
      "### Developer",
      "### User",
      "### Tool Use: `forecast`",
      "### Tool Result",
      "### Tool Use: `web_search_call`",
      "### Assistant",
    ]);
    for (const snippet of [
      "Be brief",
      "Check weather",
      "Seattle?",
      "[Image Attached]",
      '"city": "Seattle"',
      "sunny",
      "Clear skies",
    ]) {
      expect(markdown).toContain(snippet);
    }
    expect(markdown).not.toMatch(/opaque|private/);
    expect(tools).toContain("local.check");
    expect(tools).toContain("web_search");
    expect(tools).toContain('"type": "object"');
  });

  it("accepts string input, standalone content parts and missing message types", () => {
    expect(parseRequestMarkdownAnalysis('{"input":"Hello"}')).toBe("### User\n\nHello");
    const input = [
      null,
      { type: "input_text", text: "intro" },
      { role: "user", content: "question" },
      { role: "assistant", content: [{ text: "answer" }] },
    ];
    expect(parseRequestMarkdownAnalysis(JSON.stringify({ input }))).toContain(
      "intro\n\n### User\n\nquestion\n\n### Assistant\n\nanswer"
    );
  });

  it("recognizes chat tool calls, tool roles and nested schemas with null content", () => {
    const body = JSON.stringify({
      messages: [
        { role: "system", content: "rules" },
        {
          role: "assistant",
          content: null,
          tool_calls: [null, { function: { name: "search", arguments: '{"q":"x"}' } }],
        },
        { role: "tool", content: "result\n```\nmore" },
      ],
      tools: [
        {
          type: "function",
          function: { name: "search", description: "Look up", parameters: { required: ["q"] } },
        },
      ],
    });
    const md = parseRequestMarkdownAnalysis(body);
    expect(md).toContain("### System\n\nrules");
    expect(md).toContain("### Tool Use: `search`");
    expect(md).toContain("````text\nresult\n```\nmore\n````");
    expect(parseToolsMarkdown(body)).toContain("Look up");
    expect(parseToolsMarkdown(body)).toContain("required");
  });

  it("keeps Anthropic blocks, including a malformed tool argument, without losing other messages", () => {
    const md = parseRequestMarkdownAnalysis(
      JSON.stringify({
        system: [{ type: "text", text: "rules" }],
        messages: [
          null,
          { role: "assistant", content: [{ type: "tool_use", name: "calc", input: "{bad" }] },
          {
            role: "user",
            content: [null, { type: "tool_result", content: [{ type: "text", text: "42" }] }],
          },
        ],
      })
    );
    expect(md).toContain("> rules");
    expect(md).toContain("{bad");
    expect(md).toContain("### Tool Result\n\n```text\n42");
  });

  it("handles Gemini system instructions, parts, calls and function declarations", () => {
    const { markdown, tools } = analyzeLogRequest(
      JSON.stringify({
        systemInstruction: { parts: [{ text: "start" }] },
        contents: [
          { role: "user", parts: [{ text: "ping" }, { inlineData: { data: "private" } }] },
          { role: "model", parts: [{ functionCall: { name: "echo", args: { value: 1 } } }] },
          {
            role: "user",
            parts: [{ functionResponse: { name: "echo", response: { result: "pong" } } }],
          },
        ],
        tools: [{ functionDeclarations: [{ name: "echo", parameters: { type: "OBJECT" } }] }],
      })
    );
    expect(markdown).toContain("> start");
    expect(markdown).toContain("ping");
    expect(markdown).not.toContain("private");
    expect(markdown).toContain("### Assistant\n\n### Tool Use: `echo`");
    expect(markdown).toContain("pong");
    expect(tools).toContain("OBJECT");
  });

  it("falls back to the original body when the converted one is truncated or unsupported", () => {
    const raw = '{"input":"intact"}';
    expect(analyzeLogRequest('{"input":"...\n…[truncated 25 bytes]', raw).markdown).toContain(
      "intact"
    );
    expect(analyzeLogRequest('{"tools":[{"name":"kept"}]}', raw)).toEqual({
      markdown: "### User\n\nintact",
      tools: "### `kept`",
    });
    expect(parseRequestMarkdownAnalysis("not-json")).toContain("Failed to parse");
    expect(parseToolsMarkdown("not-json")).toBeNull();
  });
});

describe("log response analysis", () => {
  it("accepts event-only type names, compact multiline data and incomplete Responses", () => {
    const raw =
      'event:response.incomplete\r\ndata:{"response":{\r\ndata: "usage":{"output_tokens":7}}}\r\n\r\n';
    expect(JSON.parse(reconstructResponseStructuredJson(raw))).toEqual({
      usage: { output_tokens: 7 },
    });
  });

  it("recognizes Chat deltas without object and merges separate usage events", () => {
    const raw =
      'data:{"choices":[null]}\ndata:{"choices":[{"delta":{"content":"ok"}}],"usage":{"prompt_tokens":4}}\ndata:{"usage":{"completion_tokens":2}}\ndata:[DONE]';
    expect(JSON.parse(reconstructResponseStructuredJson(raw))).toMatchObject({
      choices: [{ message: { content: "ok" } }],
      usage: { prompt_tokens: 4, completion_tokens: 2 },
    });
  });

  it("accepts Anthropic events with no space after data and no JSON type field", () => {
    const raw =
      'event:message_start\ndata:{"message":{"role":"assistant","usage":{"input_tokens":3}}}\n\nevent:message_delta\ndata:{"usage":{"output_tokens":6}}';
    expect(JSON.parse(reconstructResponseStructuredJson(raw))).toMatchObject({
      role: "assistant",
      usage: { input_tokens: 3, output_tokens: 6 },
    });
  });
});

describe("legacy partial request logs", () => {
  const marker = "\n…[truncated 827327 bytes]";
  it("recovers both truncated copies when a stream request is cut inside an encrypted item", () => {
    const prefix =
      '{"model":"example","input":[{"role":"developer","content":"rules"},{"role":"user","content":[{"type":"input_text","text":"question"}]},{"type":"reasoning","encrypted_content":"';
    const raw = prefix + "Z".repeat(1048576 - prefix.length) + marker;
    const result = analyzeLogRequest(raw, raw.replace("example", "other"));
    expect(result.partial).toBe(true);
    expect(result.markdown).toBe("### Developer\n\nrules\n\n### User\n\nquestion");
    expect(result.tools).toBeNull();
  });

  it("recovers text without interpreting brackets, quotes or dangling escapes as delimiters", () => {
    const text = '你好, {"ok":[1]} \\ test';
    const raw = JSON.stringify({ messages: [{ role: "user", content: text }] }).slice(0, -4);
    for (const escape of ["", "\\", "\\u", "\\u4f6"]) {
      expect(analyzeLogRequest(raw + escape + marker).markdown).toBe(`### User\n\n${text}…`);
    }
    expect(analyzeLogRequest(raw).markdown).toContain("Failed to parse");
  });

  it("retains prior turns at every possible cut in an incomplete nested object", () => {
    const prefix = '{"contents":[{"role":"user","parts":[{"text":"preserved"}]},';
    const rest =
      '{"role":"model","parts":[{"functionCall":{"name":"lookup","args":{"a":1.2,"b":false,"c":null,"q":"hi"}}}]}]}';
    for (let i = 0; i < rest.length; i++) {
      const result = analyzeLogRequest(prefix + rest.slice(0, i) + marker);
      expect(result.markdown, `prefix ${i}`).toContain("preserved");
      expect(result.partial).toBe(true);
    }
  });
});
