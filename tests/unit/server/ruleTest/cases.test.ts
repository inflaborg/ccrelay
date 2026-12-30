/* eslint-disable @typescript-eslint/naming-convention -- wire field names */

import { describe, expect, it } from "vitest";
import { judgeChat, judgeTools, outboundDroppedTools } from "@/server/ruleTest/cases";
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
