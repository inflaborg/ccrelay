/* eslint-disable @typescript-eslint/naming-convention -- wire field names in fixtures */

import { describe, expect, it } from "vitest";
import { matchHostedToolRuleForBaseUrl } from "@/converter/platform-transforms";
import { BodyProcessor } from "@/server/request/bodyProcessor";
import type { RoutingContext } from "@/server/request/context";
import type { Provider } from "@/types";

const UNION = {
  type: "object",
  properties: {},
  oneOf: [
    { type: "object", properties: { a: { type: "string" } }, required: ["a"] },
    { type: "object", properties: { b: { type: "integer" } }, required: ["b"] },
  ],
};

function outbound(
  baseUrl: string,
  model: string,
  openaiCompat?: Provider["openaiCompat"]
): Record<string, unknown> {
  const p: Provider = {
    id: "p",
    name: "P",
    baseUrl,
    mode: "inject",
    providerType: "openai_chat",
    apiKey: "k",
    ...(openaiCompat ? { openaiCompat } : {}),
  };
  const routing: RoutingContext = {
    blocked: false,
    method: "POST",
    path: "/openai/v1/chat/completions",
    provider: p,
    clientHeaders: {},
    headers: {},
    targetUrl: `${baseUrl}/chat/completions`,
    targetPath: "/chat/completions",
    targetQuery: "",
    isRouted: true,
    isOpenAIProvider: true,
    clientSurface: "openai",
  };
  const body = {
    model,
    messages: [{ role: "user", content: "Say OK" }],
    tools: [{ type: "function", function: { name: "demo", description: "d", parameters: UNION } }],
    tool_choice: "auto",
    stop: ["ZZZ"],
    reasoning_effort: "high",
    presence_penalty: 0.1,
    stream: true,
  };
  const out = new BodyProcessor().process(Buffer.from(JSON.stringify(body)), routing, false);
  return JSON.parse(out.body.toString("utf-8")) as Record<string, unknown>;
}

function toolSchema(body: Record<string, unknown>): Record<string, unknown> {
  const tools = body.tools as Array<{ function: { parameters: Record<string, unknown> } }>;
  return tools[0].function.parameters;
}

describe("Grok changes do not alter other platforms", () => {
  it("keeps root unions, stop, and prior effort handling", () => {
    const azureGpt = outbound("https://example.cognitiveservices.azure.com/openai/v1", "gpt-5.4");
    expect(toolSchema(azureGpt).oneOf).toEqual(UNION.oneOf);
    expect(azureGpt.stop).toEqual(["ZZZ"]);
    expect(azureGpt.reasoning_effort).toBe("none");
    expect(azureGpt.presence_penalty).toBe(0.1);

    const azureCompatGpt = outbound(
      "https://llm-router.internal.hysp.org/v1",
      "gpt-5.6-terra",
      "azure_openai"
    );
    expect(toolSchema(azureCompatGpt).oneOf).toEqual(UNION.oneOf);
    expect(azureCompatGpt.reasoning_effort).toBe("none");

    const glm = outbound("https://api.z.ai/v1", "glm-5.4");
    expect(toolSchema(glm).oneOf).toEqual(UNION.oneOf);
    expect(glm.stop).toEqual(["ZZZ"]);
    expect(glm.reasoning_effort).toBeUndefined();

    const gemini = outbound(
      "https://generativelanguage.googleapis.com/v1beta/openai",
      "gemini-2.5-pro"
    );
    expect(toolSchema(gemini).oneOf).toEqual(UNION.oneOf);
    expect(gemini.reasoning_effort).toBeUndefined();

    const deepseek = outbound("https://api.deepseek.com/v1", "deepseek-chat");
    expect(toolSchema(deepseek).oneOf).toEqual(UNION.oneOf);
    expect(deepseek.reasoning_effort).toBe("high");
    expect(deepseek.presence_penalty).toBeUndefined();

    for (const [base, model] of [
      ["https://api.minimax.io/v1", "MiniMax-M2"],
      ["https://api.xiaomimimo.com/v1", "mimo-v2"],
      ["https://api.longcat.chat/openai", "LongCat-Flash-Chat"],
      ["https://example.com/v1", "some-model"],
      ["https://example.com/v1", "grok-4.7"],
    ] as const) {
      const body = outbound(base, model);
      expect(toolSchema(body).oneOf).toEqual(UNION.oneOf);
      expect(body.stop).toEqual(["ZZZ"]);
      expect(body.reasoning_effort).toBeUndefined();
      expect(body.presence_penalty).toBe(0.1);
    }
  });

  it("still strips Grok reasoning_effort on unknown hosts", () => {
    const body = outbound("https://example.com/v1", "grok-4.7");
    expect(body.reasoning_effort).toBeUndefined();
    expect(toolSchema(body).oneOf).toEqual(UNION.oneOf);
  });
});

describe("xAI hostname matching", () => {
  it("matches official and regional xAI hosts", () => {
    expect(matchHostedToolRuleForBaseUrl("https://api.x.ai/v1", {})?.provider).toBe("xai");
    expect(matchHostedToolRuleForBaseUrl("https://us.api.x.ai/v1", {})?.provider).toBe("xai");
    expect(matchHostedToolRuleForBaseUrl("https://api.grok.com/v1", {})?.provider).toBe("xai");
  });

  it("does not steal GLM or partial hosts", () => {
    expect(matchHostedToolRuleForBaseUrl("https://api.z.ai/v1", {})?.provider).toBe("glm");
    expect(matchHostedToolRuleForBaseUrl("https://notapi.x.ai/v1", {})).toBeUndefined();
  });
});
