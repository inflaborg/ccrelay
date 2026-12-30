/* eslint-disable @typescript-eslint/naming-convention -- wire field names */

import { describe, expect, it } from "vitest";
import { convertResponsesApiJsonToChatCompletion } from "@/converter/adapters/openai-responses-to-chat-response";

describe("convertResponsesApiJsonToChatCompletion", () => {
  it("maps text, citations, tools, reasoning, length, and usage", () => {
    const chat = convertResponsesApiJsonToChatCompletion(
      {
        id: "resp_1",
        object: "response",
        created_at: 10,
        model: "grok-4.7",
        status: "incomplete",
        incomplete_details: { reason: "max_output_tokens" },
        output: [
          {
            type: "reasoning",
            summary: [{ type: "summary_text", text: "think" }],
          },
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: "Paris",
                annotations: [{ type: "url_citation", url: "https://example.com", title: "Ex" }],
              },
            ],
          },
          {
            type: "function_call",
            call_id: "call_1",
            name: "lookup",
            arguments: '{"city":"Paris"}',
          },
        ],
        usage: { input_tokens: 3, output_tokens: 4, total_tokens: 7 },
      },
      "client-model"
    );
    expect(chat.choices[0].message.content).toBe("Paris");
    expect(chat.choices[0].message.reasoning_content).toBe("think");
    expect(chat.choices[0].message.annotations?.[0]?.url_citation?.url).toBe("https://example.com");
    expect(chat.choices[0].message.tool_calls?.[0]?.function.name).toBe("lookup");
    expect(chat.choices[0].finish_reason).toBe("tool_calls");
    expect(chat.usage).toEqual({ prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 });
  });

  it("uses length when the reply was truncated and has no tool calls", () => {
    const chat = convertResponsesApiJsonToChatCompletion(
      {
        id: "resp_2",
        object: "response",
        model: "m",
        status: "incomplete",
        incomplete_details: { reason: "max_output_tokens" },
        output: [{ type: "message", content: [{ type: "output_text", text: "cut" }] }],
      },
      "m"
    );
    expect(chat.choices[0].finish_reason).toBe("length");
  });
});
