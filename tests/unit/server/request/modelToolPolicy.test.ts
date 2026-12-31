/* eslint-disable @typescript-eslint/naming-convention -- OpenAI fields */
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { BodyProcessor } from "@/server/request/bodyProcessor";
import type { RoutingContext } from "@/server/request/context";
import type { Provider } from "@/types";
import { loadModelProfiles, modelProfilesPath } from "@/config/modelProfiles";
import { defaultModelCapabilities, modelKey } from "@/converter/model-meta/profiles";
import { modelConnection, resolveModelCapabilities } from "@/converter/model-meta/toolCapabilities";
import {
  buildCodexModelCatalogJson,
  collectCodexModelsFromProvider,
  collectCodexModelsFromSmartRouting,
} from "@/api/codexModelCatalog";

const astra = "gpt-6.3-astra";
const identity = { providerId: "demo", modelId: astra };
const azure: Provider = {
  id: "demo",
  name: "Demo",
  baseUrl: "https://example.openai.azure.com/openai/v1",
  providerType: "openai_chat",
  mode: "inject",
};
const fn = { type: "function", name: "read_file", parameters: { type: "object", properties: {} } };
function processRequest(
  model: string,
  provider: Provider,
  fields: Record<string, unknown> = {},
  originator = "codex_cli_rs"
) {
  const routing: RoutingContext = {
    provider,
    clientHeaders: { originator },
    headers: {},
    method: "POST",
    clientSurface: "openai_responses",
    path: "/openai/responses",
    targetPath: "/responses",
    targetUrl: provider.baseUrl + "/responses",
    targetQuery: "",
    blocked: false,
    isRouted: true,
    isOpenAIProvider: true,
  };
  const body = Buffer.from(
    JSON.stringify({ model, input: "hello", reasoning: { effort: "high" }, tools: [fn], ...fields })
  );
  const result = new BodyProcessor().process(body, routing, true);
  expect(result.requestBodyLog).toBe(result.body.toString());
  return { ...result, payload: JSON.parse(result.body.toString()) as Record<string, unknown> };
}

describe("tool support after routing", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-tool-test-"));
    vi.stubEnv("HOME", dir);
    vi.stubEnv("USERPROFILE", dir);
    loadModelProfiles([identity]);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it.each([
    astra,
    "gpt-6.2-astra",
    "gpt-6.2-sol",
    "gpt-6.1-sol",
    "gpt-6-astra",
    "gpt-6.3-astra-2026-12-11",
  ])("does not send %s tools to Azure Chat, even when explicitly enabled", modelId => {
    loadModelProfiles([], undefined, {
      ...identity,
      modelId,
      scope: "codex",
      values: { tools: true, parallelTools: true },
    });
    const result = processRequest(modelId, azure);
    expect(result.toolError).toContain("Responses API");
    expect(result.payload.reasoning_effort).not.toBe("none");
    expect(processRequest(modelId, azure, { tools: [] }).toolError).toBeUndefined();
    expect(processRequest(modelId, { ...azure, platformRule: "none" }).toolError).toBeUndefined();
  });
  it.each(["gpt-6-sol", "gpt-6-luna", "gpt-6.1-terra"])(
    "Azure Chat uses none with %s functions only",
    model => {
      const out = processRequest(model, azure, { parallel_tool_calls: true });
      expect(out.toolError).toBeUndefined();
      expect(out.payload).toMatchObject({ reasoning_effort: "none", parallel_tool_calls: false });
      expect(processRequest(model, azure, { tools: [] }).payload.reasoning_effort).toBe("high");
      expect(
        processRequest(model, { ...azure, baseUrl: "https://other.example" }).payload
          .reasoning_effort
      ).toBe("high");
    }
  );
  it.each(["openai", "openai_responses"] as const)(
    "matches preview, catalog and wire for %s",
    providerType => {
      const provider = { ...azure, providerType, customModelsList: [astra] };
      const profile = defaultModelCapabilities(astra);
      const caps = resolveModelCapabilities(astra, modelConnection(provider), profile);
      expect(caps).toMatchObject({ tools: true, parallelTools: true });
      expect(
        buildCodexModelCatalogJson(collectCodexModelsFromProvider(provider)).models[0]
      ).toMatchObject({ supports_parallel_tool_calls: true });
      expect(processRequest(astra, provider).payload).toMatchObject({
        parallel_tool_calls: true,
        reasoning: { effort: "high" },
      });
      expect(
        processRequest(astra, provider, { parallel_tool_calls: false }).payload.parallel_tool_calls
      ).toBe(false);
      loadModelProfiles([], undefined, {
        ...identity,
        scope: "codex",
        values: { parallelTools: false },
      });
      expect(
        processRequest(astra, provider, { parallel_tool_calls: true }, "codex_chatgpt_desktop")
          .payload.parallel_tool_calls
      ).toBe(false);
      expect(
        processRequest(astra, provider, { parallel_tool_calls: true }, "other").payload
          .parallel_tool_calls
      ).toBe(true);
      loadModelProfiles([], undefined, { ...identity, scope: "codex", values: { tools: false } });
      expect(
        processRequest(astra, provider, { tools: [fn, { type: "web_search" }] }).payload.tools
      ).toEqual([{ type: "web_search" }]);
    }
  );
  it("uses mapped model and provider for smart routing and manually forced Azure rules", () => {
    const provider = {
      ...azure,
      baseUrl: "https://gateway.example",
      platformRule: "azure-openai",
      modelMap: [{ pattern: "alias", model: astra }],
    };
    const refs = collectCodexModelsFromSmartRouting(
      [
        {
          publicId: "demo:alias",
          upstreamModelId: "alias",
          providerId: "demo",
          protocol: "openai_chat",
          source: "custom",
          aliasHash: "x",
          fetchedAt: 1,
        },
      ],
      undefined,
      { providers: { demo: provider } }
    );
    expect(refs[0].identity).toEqual(identity);
    expect(buildCodexModelCatalogJson(refs).models[0]).toMatchObject({
      supports_parallel_tool_calls: false,
    });
    expect(processRequest("alias", provider).toolError).toContain("Responses API");
  });
  it("applies the actual Chat wire on a request-specific fallback and preserves opt-outs", () => {
    loadModelProfiles([], undefined, {
      ...identity,
      scope: "global",
      values: { ...defaultModelCapabilities(astra), parallelTools: "responses" },
    });
    const provider: Provider = { ...azure, baseUrl: "https://api.x.ai/v1", providerType: "openai" };
    const out = processRequest(astra, provider, {
      tools: [fn, { type: "custom", name: "extra" }],
      parallel_tool_calls: true,
    });
    expect(out.upstreamWire).toBe("chat");
    expect(out.payload.parallel_tool_calls).toBe(false);
    expect(
      processRequest(
        astra,
        { ...provider, providerType: "anthropic" },
        { parallel_tool_calls: false }
      ).payload.tool_choice
    ).toMatchObject({ disable_parallel_tool_use: true });
  });
  it("upgrades blanket v1 defaults without losing Codex opt-outs or manual limits", () => {
    const file = modelProfilesPath();
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        profiles: [
          {
            ...identity,
            global: {
              contextWindow: 320000,
              maxInputTokens: null,
              reasoning: true,
              image: false,
              parallelTools: false,
            },
            codex: { parallelTools: false },
          },
        ],
      })
    );
    const profile = loadModelProfiles([]).get(modelKey(identity))!;
    expect(profile.global).toMatchObject({
      contextWindow: 320000,
      image: false,
      parallelTools: "auto",
    });
    expect(profile.codex.parallelTools).toBe(false);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toMatchObject({ version: 2 });
  });
});
