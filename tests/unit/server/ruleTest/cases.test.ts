/* eslint-disable @typescript-eslint/naming-convention -- wire field names */

import { describe, expect, it } from "vitest";
import {
  convertUpstreamForClient,
  judgeChat,
  judgeTools,
  judgeWebSearch,
  outboundDroppedTools,
} from "@/server/ruleTest/cases";
import type { Provider } from "@/types";
import { detectResponseFingerprint } from "@/server/ruleTest/fingerprint";

describe("rule test judges", () => {
  it("fails when tools were dropped even if the request succeeded", () => {
    expect(outboundDroppedTools(JSON.stringify({ model: "m", messages: [] }), true)).toBe(true);
    expect(judgeTools({ content: [{ type: "text", text: "ok" }] }, true)).toEqual({
      status: "fail",
      reason: "tools_dropped",
    });
  });

  it("marks leaked think tags as degraded", () => {
    expect(
      judgeChat({ content: [{ type: "text", text: "<think>x</think>hello" }] }, false)
    ).toEqual({
      status: "degraded",
      reason: "think_tag_leak",
    });
  });

  it("restores namespaced Codex tool names when converting a Chat reply", () => {
    const provider: Provider = {
      id: "grok",
      name: "grok",
      baseUrl: "https://api.grok.com/v1",
      mode: "inject",
      providerType: "openai",
      enabled: true,
    };
    const converted = convertUpstreamForClient({
      rawBody: JSON.stringify({
        id: "chatcmpl_1",
        object: "chat.completion",
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: { name: "codex__lookup", arguments: '{"city":"Paris"}' },
                },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
      }),
      contentType: "application/json",
      provider,
      clientPath: "/openai/responses",
      originalModel: "grok-4.7",
      upstreamWire: "chat",
      originalResponsesEcho: {
        tools: [],
        toolNameAliases: { codex__lookup: { namespace: "codex", name: "lookup" } },
      },
    });
    expect(judgeTools(converted, false)).toEqual({ status: "pass" });
  });

  it("does not treat an echoed tools list as a successful search", () => {
    expect(
      judgeWebSearch(
        { tools: [{ type: "web_search" }], output: [{ type: "message" }] },
        JSON.stringify({ tools: [{ type: "web_search" }], output: [] })
      )
    ).toEqual({ status: "unsupported", reason: "search_not_executed" });
    expect(
      judgeWebSearch(
        { output: [{ type: "web_search_call" }] },
        JSON.stringify({ output: [{ type: "web_search_call" }] })
      )
    ).toEqual({ status: "pass" });
  });

  it("detects confirmed fingerprints", () => {
    expect(detectResponseFingerprint(JSON.stringify({ prompt_filter_results: [] }))).toBe(
      "azure-openai"
    );
    expect(detectResponseFingerprint(JSON.stringify({ base_resp: { status_code: 0 } }))).toBe(
      "minimax"
    );
    expect(detectResponseFingerprint(JSON.stringify({ usage: { cost_in_usd_ticks: 1 } }))).toBe(
      "xai"
    );
    expect(
      detectResponseFingerprint(JSON.stringify({ usage: { prompt_cache_hit_tokens: 2 } }))
    ).toBe("deepseek");
    expect(detectResponseFingerprint(JSON.stringify({ request_id: "abc" }))).toBe("glm");
  });
});
