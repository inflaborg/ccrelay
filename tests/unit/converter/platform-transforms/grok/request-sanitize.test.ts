/* eslint-disable @typescript-eslint/naming-convention -- OpenAI wire field names */

import { describe, expect, it } from "vitest";
import {
  azureGrokChatSanitize,
  azureGrokResponsesSanitize,
  grokSanitizeOwnsChatRequest,
  isGrokModel,
  normalizeGrokReasoningEffort,
  xaiChatSanitize,
} from "@/converter/platform-transforms";

const UNION = {
  type: "object",
  properties: {},
  $defs: {
    A: { type: "object", properties: { a: { type: "string" } }, required: ["a"] },
  },
  oneOf: [{ $ref: "#/$defs/A" }],
};

function chatBody(model: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    model,
    messages: [{ role: "user", content: "hi" }],
    tools: [{ type: "function", function: { name: "demo", parameters: structuredClone(UNION) } }],
    tool_choice: "auto",
    stop: ["ZZZ"],
    presence_penalty: 0.1,
    frequency_penalty: 0.2,
    reasoning_effort: "high",
    ...extra,
  };
}

describe("isGrokModel", () => {
  it("matches bare and prefixed Grok ids", () => {
    expect(isGrokModel("grok-4.7")).toBe(true);
    expect(isGrokModel("azure-grok-4.3")).toBe(true);
    expect(isGrokModel("xai/grok-4.6")).toBe(true);
    expect(isGrokModel("llm-router-dev-grok:grok-4.6")).toBe(true);
    expect(isGrokModel("gpt-5.4")).toBe(false);
  });
});

describe("normalizeGrokReasoningEffort", () => {
  it("keeps low through xhigh on 4.5/4.6/4.7 and maps max to xhigh", () => {
    for (const model of ["grok-4.5", "grok-4.6", "grok-4.7"]) {
      expect(normalizeGrokReasoningEffort("high", model, "xai")).toBe("high");
      expect(normalizeGrokReasoningEffort("xhigh", model, "xai")).toBe("xhigh");
      expect(normalizeGrokReasoningEffort("max", model, "azure")).toBe("xhigh");
      expect(normalizeGrokReasoningEffort("minimal", model, "xai")).toBe("low");
      expect(normalizeGrokReasoningEffort("none", model, "xai")).toBe("low");
    }
  });

  it("keeps none only on xAI grok-4.3", () => {
    expect(normalizeGrokReasoningEffort("none", "grok-4.3", "xai")).toBe("none");
    expect(normalizeGrokReasoningEffort("none", "grok-4.3", "azure")).toBe("low");
    expect(normalizeGrokReasoningEffort("max", "grok-4.3", "xai")).toBe("xhigh");
  });

  it("omits effort for grok-4.20 so 4.20 is not treated as newer than 4.6", () => {
    expect(normalizeGrokReasoningEffort("high", "grok-4.20-0309-reasoning", "xai")).toBeUndefined();
    expect(normalizeGrokReasoningEffort("low", "grok-4.20-non-reasoning", "xai")).toBeUndefined();
  });
});

describe("xaiChatSanitize", () => {
  it("inlines the union, drops stop and penalties, and keeps reasoning_effort", () => {
    const body = chatBody("grok-4.7");
    xaiChatSanitize(body);
    const params = (body.tools as Array<{ function: { parameters: Record<string, unknown> } }>)[0]
      .function.parameters;
    expect(
      (params.oneOf as unknown[]).every(b => (b as { $ref?: string }).$ref === undefined)
    ).toBe(true);
    expect(body.stop).toBeUndefined();
    expect(body.presence_penalty).toBeUndefined();
    expect(body.frequency_penalty).toBeUndefined();
    expect(body.reasoning_effort).toBe("high");
  });

  it("keeps stop on non-reasoning models and drops effort on grok-4.20", () => {
    const body = chatBody("grok-4.20-0309-non-reasoning");
    xaiChatSanitize(body);
    expect(body.stop).toEqual(["ZZZ"]);
    expect(body.reasoning_effort).toBeUndefined();
  });

  it("maps max to xhigh", () => {
    const body = chatBody("grok-4.7", { reasoning_effort: "max" });
    xaiChatSanitize(body);
    expect(body.reasoning_effort).toBe("xhigh");
  });

  it("drops tool_choice when no tools remain", () => {
    const body: Record<string, unknown> = {
      model: "grok-4.7",
      messages: [],
      tool_choice: "auto",
    };
    xaiChatSanitize(body);
    expect(body.tool_choice).toBeUndefined();
  });

  it("fills missing parameters", () => {
    const body: Record<string, unknown> = {
      model: "grok-4.7",
      tools: [{ type: "function", function: { name: "demo" } }],
    };
    xaiChatSanitize(body);
    expect(
      (body.tools as Array<{ function: { parameters: unknown } }>)[0].function.parameters
    ).toEqual({ type: "object", properties: {} });
  });
});

describe("azure Grok sanitize", () => {
  it("merges unions for Azure Grok chat and leaves GPT bodies alone", () => {
    const grok = chatBody("grok-4.6");
    azureGrokChatSanitize(grok);
    const params = (grok.tools as Array<{ function: { parameters: Record<string, unknown> } }>)[0]
      .function.parameters;
    expect(params.oneOf).toBeUndefined();
    expect(params.type).toBe("object");
    expect(grok.reasoning_effort).toBe("high");
    expect(grok.stop).toBeUndefined();

    const gpt = chatBody("gpt-5.4");
    const before = structuredClone(gpt);
    azureGrokChatSanitize(gpt);
    expect(gpt).toEqual(before);
  });

  it("merges flat Responses tools and maps reasoning.effort max", () => {
    const body: Record<string, unknown> = {
      model: "grok-4.6",
      reasoning: { effort: "max" },
      tools: [
        { type: "function", name: "demo", parameters: structuredClone(UNION) },
        { type: "web_search" },
      ],
    };
    azureGrokResponsesSanitize(body);
    const tool = (body.tools as Array<Record<string, unknown>>)[0];
    expect((tool.parameters as Record<string, unknown>).oneOf).toBeUndefined();
    expect((body.reasoning as { effort: string }).effort).toBe("xhigh");
    expect((body.tools as unknown[])[1]).toEqual({ type: "web_search" });
  });
});

describe("grokSanitizeOwnsChatRequest", () => {
  it("owns xAI hosts and Azure Grok, not Azure GPT or unknown hosts", () => {
    expect(grokSanitizeOwnsChatRequest("https://api.grok.com/v1", "grok-4.7", {})).toBe(true);
    expect(grokSanitizeOwnsChatRequest("https://api.x.ai/v1", "grok-4.6", {})).toBe(true);
    expect(
      grokSanitizeOwnsChatRequest("https://llm-router.internal.hysp.org/v1", "grok-4.6", {
        openaiCompat: "azure_openai",
      })
    ).toBe(true);
    expect(
      grokSanitizeOwnsChatRequest(
        "https://example.cognitiveservices.azure.com/openai/v1",
        "gpt-5.4",
        {}
      )
    ).toBe(false);
    expect(grokSanitizeOwnsChatRequest("https://example.com/v1", "grok-4.7", {})).toBe(false);
  });
});
