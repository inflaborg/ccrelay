/* eslint-disable @typescript-eslint/naming-convention -- HTTP and client wire fields */
import { Readable } from "stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeWizardEndpointTest, snapshotToTempProvider } from "@/api/wizardUpstream";
import {
  asChatResponse,
  type UpstreamResponse,
} from "@/converter/adapters/google-ai-platform/response";
import { isTokenUsageRequestPath } from "@/converter/paths";
import { matchHostedToolRuleForBaseUrl } from "@/converter/platform-transforms";
import { maskHeadersForLog } from "@/server/headerMask";
import { BodyProcessor } from "@/server/request/bodyProcessor";
import type { RoutingContext } from "@/server/request/context";
import { prepareProviderHeaders } from "@/server/router";
import { GOOGLE_AI_PLATFORM_BASE, isGoogleAIPlatform } from "@/shared/googleAIPlatform";
import { detectPlatformRuleId } from "@/shared/platformRules";
import { generateProviders } from "../../../../web/src/features/providers/wizard/engine";
import {
  defaultModelIdsAsText,
  getPresetById,
} from "../../../../web/src/features/providers/wizard/presets";

const key = "fake-vertex-key-not-real";
const model = "gemini-3.8-flash";
const preset = getPresetById("gemini-vertex")!;
const variants = generateProviders(preset, {
  apiKey: key,
  modelIds: defaultModelIdsAsText(preset).split("\n"),
  useCustomModels: true,
  claudeSupport: true,
  selections: {},
});
const provider = snapshotToTempProvider(variants[0], key);
function send(clientSurface: RoutingContext["clientSurface"], body: object) {
  const targetPath =
    clientSurface === "anthropic"
      ? "/v1/messages"
      : clientSurface === "openai_responses"
        ? "/responses"
        : "/chat/completions";
  const routing: RoutingContext = {
    method: "POST",
    provider,
    clientHeaders: {},
    headers: prepareProviderHeaders({}, provider),
    path: targetPath,
    targetPath,
    clientSurface,
    targetUrl: provider.baseUrl + targetPath,
    targetQuery: "?bogus=true",
    blocked: false,
    isRouted: true,
    isOpenAIProvider: true,
  };
  const result = new BodyProcessor().process(Buffer.from(JSON.stringify(body)), routing, true);
  return {
    ...result,
    routing,
    json: JSON.parse(result.body.toString()) as Record<string, unknown>,
  };
}
function response(chunks: Buffer[], stream = false, statusCode = 200): UpstreamResponse {
  return Object.assign(Readable.from(chunks), {
    statusCode,
    headers: {
      "content-type": stream ? "text/event-stream" : "application/json",
      "content-length": "100",
    },
  });
}
async function collect(body: Readable) {
  let result = "";
  for await (const chunk of body as AsyncIterable<Buffer>) {
    result += chunk.toString();
  }
  return result;
}
afterEach(() => vi.unstubAllGlobals());

describe("Google Cloud Gemini publisher endpoint", () => {
  it("keeps the native API-key route separate from AI Studio and OAuth hosts", () => {
    expect(provider).toMatchObject({
      mode: "inject",
      authHeader: "x-goog-api-key",
      useCustomModelsList: true,
      platformRule: "gemini",
    });
    expect(detectPlatformRuleId(provider.baseUrl)).toBe("gemini");
    expect(matchHostedToolRuleForBaseUrl(provider.baseUrl, {})?.provider).toBe("gemini");
    expect(isGoogleAIPlatform(getPresetById("gemini-openai")?.fixedBaseUrl)).toBe(false);
    expect(
      isGoogleAIPlatform(
        "https://aiplatform.googleapis.com/v1/projects/demo/locations/global/endpoints/openapi"
      )
    ).toBe(false);
    expect(
      isGoogleAIPlatform("https://aiplatform.googleapis.com.example.org/v1/publishers/google")
    ).toBe(false);
    const headers = prepareProviderHeaders(
      { Authorization: "Bearer other", "x-api-key": "other", "X-Goog-Api-Key": "other" },
      provider
    );
    expect(headers).toEqual({ "x-goog-api-key": key });
    expect(maskHeadersForLog(headers)).not.toContain(key);
  });
  it("runs the connection test with the actual model and x-goog-api-key", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "STOP" }] }))
      .mockResolvedValueOnce(Response.json({ error: { code: 404 } }, { status: 404 }));
    vi.stubGlobal("fetch", mock);
    const options = { apiKey: key, modelId: "claude-sonnet-4", variants };
    const test = await executeWizardEndpointTest(options);
    expect(test.results[0].pass).toBe(true);
    const [url, init] = mock.mock.calls[0];
    expect(url).toBe(`${GOOGLE_AI_PLATFORM_BASE}/models/${model}:generateContent`);
    expect(init?.headers).toMatchObject({ "x-goog-api-key": key });
    expect(init?.headers).not.toHaveProperty("authorization");
    expect(JSON.parse(Buffer.isBuffer(init?.body) ? init.body.toString() : "{}")).toMatchObject({
      contents: [{ role: "user", parts: [{ text: "hi" }] }],
    });
    expect(JSON.stringify(test)).not.toContain(key);
    expect((await executeWizardEndpointTest(options)).results[0].detail).toBe("vertex_model");
  });
  it("converts Chat system instructions, images, limits, thinking and tool choice", () => {
    const r = send("openai", {
      model,
      messages: [
        { role: "system", content: "short" },
        {
          role: "user",
          content: [
            { type: "text", text: "look" },
            { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
          ],
        },
      ],
      tools: [{ type: "function", function: { name: "inspect", parameters: { type: "object" } } }],
      tool_choice: { type: "function", function: { name: "inspect" } },
      reasoning_effort: "high",
      max_tokens: 300,
      stream: true,
    });
    expect(r.toolError).toBeUndefined();
    expect(r.routing.targetUrl).toBe(
      `${GOOGLE_AI_PLATFORM_BASE}/models/${model}:streamGenerateContent?alt=sse`
    );
    expect(isTokenUsageRequestPath("POST", r.routing.targetPath)).toBe(true);
    expect(r.json).toMatchObject({
      systemInstruction: { parts: [{ text: "short" }] },
      contents: [
        {
          role: "user",
          parts: [{ text: "look" }, { inlineData: { mimeType: "image/png", data: "AAAA" } }],
        },
      ],
      generationConfig: { maxOutputTokens: 300, thinkingConfig: { thinkingLevel: "HIGH" } },
      tools: [
        { functionDeclarations: [{ name: "inspect", parametersJsonSchema: { type: "object" } }] },
      ],
      toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["inspect"] } },
    });
    expect(r.json).not.toHaveProperty("model");
    expect(r.json).not.toHaveProperty("stream");
    expect(r.requestBodyLog).not.toContain(key);
  });
  it("translates Anthropic requests after model mapping and rejects non-model paths", () => {
    const r = send("anthropic", {
      model: "claude-haiku-any",
      system: "hello",
      messages: [{ role: "user", content: "hi" }],
      stream: true,
    });
    expect(r.routing.targetUrl).toBe(
      `${GOOGLE_AI_PLATFORM_BASE}/models/${model}:streamGenerateContent?alt=sse`
    );
    expect(r.streamRequested).toBe(true);
    expect(
      send("openai", { model: "gemini-../bad?key=test", messages: [] }).toolError
    ).toBeTruthy();
  });
  it("round-trips a signed function call via a Responses client which only retains call_id", async () => {
    const native = {
      candidates: [
        {
          content: {
            parts: [
              {
                functionCall: { name: "city", args: { q: "Paris" }, id: "call_city" },
                thoughtSignature: "signature",
              },
            ],
          },
          finishReason: "STOP",
        },
      ],
      usageMetadata: {
        promptTokenCount: 20,
        candidatesTokenCount: 4,
        thoughtsTokenCount: 2,
        totalTokenCount: 26,
      },
    };
    const out = asChatResponse(response([Buffer.from(JSON.stringify(native))]), provider.id, model);
    expect(out.headers["content-length"]).toBeUndefined();
    expect(JSON.parse(await collect(out))).toMatchObject({
      choices: [
        {
          message: {
            tool_calls: [
              {
                id: "call_city",
                function: { name: "city", arguments: '{"q":"Paris"}' },
                extra_content: { google: { thought_signature: "signature" } },
              },
            ],
          },
          finish_reason: "tool_calls",
        },
      ],
      usage: { prompt_tokens: 20, completion_tokens: 6, total_tokens: 26 },
    });
    const follow = send("openai_responses", {
      model,
      input: [
        { role: "user", content: "where?" },
        { type: "function_call", name: "city", call_id: "call_city", arguments: '{"q":"Paris"}' },
        { type: "function_call_output", call_id: "call_city", output: "France" },
      ],
    });
    expect(follow.json.contents).toEqual([
      { role: "user", parts: [{ text: "where?" }] },
      {
        role: "model",
        parts: [
          {
            functionCall: { name: "city", id: "call_city", args: { q: "Paris" } },
            thoughtSignature: "signature",
          },
        ],
      },
      {
        role: "user",
        parts: [
          { functionResponse: { name: "city", id: "call_city", response: { output: "France" } } },
        ],
      },
    ]);
  });
  it("streams across split UTF-8 and CRLF boundaries with tool finish and usage", async () => {
    const frame = (data: object) => `data: ${JSON.stringify(data)}\r\n\r\n`;
    const bytes = Buffer.from(
      frame({
        candidates: [
          {
            content: {
              parts: [{ text: "你好" }, { functionCall: { id: "call", name: "test", args: {} } }],
            },
          },
        ],
      }) +
        frame({
          candidates: [{ finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 5, totalTokenCount: 12 },
        })
    );
    const stream = asChatResponse(
      response(
        [...bytes].map(b => Buffer.from([b])),
        true
      ),
      provider.id,
      model
    );
    const result = await collect(stream);
    expect(result).toContain("你好");
    expect(result).toContain('"finish_reason":"tool_calls"');
    expect(result).toContain('"total_tokens":12');
    expect(result.endsWith("data: [DONE]\n\n")).toBe(true);
  });
  it("preserves upstream failures and never completes a truncated stream", async () => {
    const failed = response([], false, 429);
    expect(asChatResponse(failed, provider.id, model)).toBe(failed);
    await expect(
      collect(asChatResponse(response([Buffer.from("data: {")], true), provider.id, model))
    ).rejects.toThrow("Incomplete");
  });
});
