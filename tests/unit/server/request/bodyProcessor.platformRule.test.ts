/* eslint-disable @typescript-eslint/naming-convention -- wire field names in fixtures */

import { describe, expect, it } from "vitest";
import { BodyProcessor } from "@/server/request/bodyProcessor";
import type { RoutingContext } from "@/server/request/context";
import type { Provider } from "@/types";
import { PLATFORM_RULE_IDS, type PlatformRuleId } from "@ccrelay/shared/platformRules";

const OFFICIAL: Record<PlatformRuleId, string> = {
  glm: "https://api.z.ai/v1",
  xiaomimimo: "https://api.xiaomimimo.com/v1",
  "xiaomimimo-token-plan": "https://token-plan-sgp.xiaomimimo.com/v1",
  minimax: "https://api.minimax.io/v1",
  "azure-openai": "https://example.cognitiveservices.azure.com/openai/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  deepseek: "https://api.deepseek.com/v1",
  longcat: "https://api.longcat.chat/openai",
  xai: "https://api.grok.com/v1",
};

const CUSTOM = "https://ai.corp.example/v1";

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
  path: string,
  surface: RoutingContext["clientSurface"]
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

const claudeBody = {
  model: "demo-model",
  max_tokens: 64,
  system: [{ type: "text", text: "Be brief.", cache_control: { type: "ephemeral" } }],
  messages: [{ role: "user", content: [{ type: "text", text: "Reply OK" }] }],
  thinking: { type: "adaptive" },
  output_config: { effort: "medium" },
  stream: false,
};

const codexBody = {
  model: "demo-model",
  instructions: "Use tools.",
  input: [
    { type: "message", role: "user", content: [{ type: "input_text", text: "Look up Paris" }] },
  ],
  reasoning: { effort: "medium" },
  tools: [
    {
      type: "function",
      name: "lookup",
      parameters: {
        type: "object",
        properties: { city: { type: "string" } },
        required: ["city"],
      },
    },
    { type: "custom", name: "note", description: "n", format: { type: "text" } },
  ],
  stream: false,
};

describe("manual platformRule matches the official host", () => {
  const processor = new BodyProcessor();

  it.each(PLATFORM_RULE_IDS)("%s Claude Code request", rule => {
    const official = processor.process(
      Buffer.from(JSON.stringify(claudeBody)),
      routing(provider(OFFICIAL[rule]), "/anthropic/v1/messages", "anthropic"),
      false
    );
    const manual = processor.process(
      Buffer.from(JSON.stringify(claudeBody)),
      routing(provider(CUSTOM, { platformRule: rule }), "/anthropic/v1/messages", "anthropic"),
      false
    );
    expect(manual.body.toString("utf-8")).toBe(official.body.toString("utf-8"));
  });

  it.each(PLATFORM_RULE_IDS)("%s Codex request", rule => {
    const official = processor.process(
      Buffer.from(JSON.stringify(codexBody)),
      routing(provider(OFFICIAL[rule]), "/openai/responses", "openai_responses"),
      false
    );
    const manual = processor.process(
      Buffer.from(JSON.stringify(codexBody)),
      routing(provider(CUSTOM, { platformRule: rule }), "/openai/responses", "openai_responses"),
      false
    );
    expect(manual.body.toString("utf-8")).toBe(official.body.toString("utf-8"));
  });

  it("none on an official host matches a custom host with no rule", () => {
    const officialNone = processor.process(
      Buffer.from(JSON.stringify(claudeBody)),
      routing(
        provider(OFFICIAL.glm, { platformRule: "none" }),
        "/anthropic/v1/messages",
        "anthropic"
      ),
      false
    );
    const custom = processor.process(
      Buffer.from(JSON.stringify(claudeBody)),
      routing(provider(CUSTOM), "/anthropic/v1/messages", "anthropic"),
      false
    );
    expect(officialNone.body.toString("utf-8")).toBe(custom.body.toString("utf-8"));
  });
});
