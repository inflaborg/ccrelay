/* eslint-disable @typescript-eslint/naming-convention -- OpenAI Chat Completions wire field names */
import { describe, it, expect } from "vitest";
import { sanitizeOpenAiChatRequestRecord } from "@/converter/model-meta/sanitize-openai-chat";
import { GPT6_SERIES_MODEL_IDS } from "../../../helpers/gpt6-series";

describe("sanitizeOpenAiChatRequestRecord", () => {
  it("sets reasoning_effort none when gpt-5 has function tools (Chat Completions limitation)", () => {
    const data: Record<string, unknown> = {
      model: "gpt-5.6-terra",
      reasoning_effort: "high",
      tools: [
        {
          type: "function",
          function: {
            name: "exec_command",
            parameters: { type: "object", properties: {} },
          },
        },
      ],
      messages: [{ role: "user", content: "?" }],
    };
    sanitizeOpenAiChatRequestRecord(data);
    expect(data.reasoning_effort).toBe("none");
    expect(data.tools).toHaveLength(1);
  });

  it("maps GPT-6 none to low without tools but leaves tool effort to the final wire policy", () => {
    for (const model of GPT6_SERIES_MODEL_IDS) {
      const withNone: Record<string, unknown> = {
        model,
        reasoning_effort: "none",
        messages: [{ role: "user", content: "hi" }],
      };
      sanitizeOpenAiChatRequestRecord(withNone);
      expect(withNone.reasoning_effort, model).toBe("low");

      const withTools: Record<string, unknown> = {
        model,
        reasoning_effort: "high",
        tools: [
          {
            type: "function",
            function: {
              name: "exec_command",
              parameters: { type: "object", properties: {} },
            },
          },
        ],
        messages: [{ role: "user", content: "?" }],
      };
      sanitizeOpenAiChatRequestRecord(withTools);
      expect(withTools.reasoning_effort, model).toBe("high");
    }
  });

  it("keeps max on gpt-5.6 and the gpt-6 series, and maps older gpt-5 max to xhigh", () => {
    for (const model of [...GPT6_SERIES_MODEL_IDS, "gpt-5.6-sol", "llm-router:gpt-5.6-terra"]) {
      const data: Record<string, unknown> = {
        model,
        reasoning_effort: "max",
        messages: [{ role: "user", content: "hi" }],
      };
      sanitizeOpenAiChatRequestRecord(data);
      expect(data.reasoning_effort).toBe("max");
    }

    const older: Record<string, unknown> = {
      model: "gpt-5.4",
      reasoning_effort: "max",
      messages: [{ role: "user", content: "hi" }],
    };
    sanitizeOpenAiChatRequestRecord(older);
    expect(older.reasoning_effort).toBe("xhigh");
  });

  it("keeps reasoning_effort for gpt-5 when there are no tools", () => {
    const data: Record<string, unknown> = {
      model: "gpt-5.6-terra",
      reasoning_effort: "high",
      messages: [{ role: "user", content: "hi" }],
    };
    sanitizeOpenAiChatRequestRecord(data);
    expect(data.reasoning_effort).toBe("high");
  });

  it("keeps reasoning_effort with tools for DeepSeek chat models", () => {
    const data: Record<string, unknown> = {
      model: "deepseek-v4-flash",
      reasoning_effort: "high",
      tools: [
        {
          type: "function",
          function: { name: "exec_command", parameters: { type: "object" } },
        },
      ],
      messages: [{ role: "user", content: "?" }],
    };
    sanitizeOpenAiChatRequestRecord(data);
    expect(data.reasoning_effort).toBe("high");
  });
});
