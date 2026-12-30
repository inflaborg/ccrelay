/* eslint-disable @typescript-eslint/naming-convention -- wire field names */

import { describe, expect, it } from "vitest";
import { runRuleTest, type RuleTestFetch } from "@/server/ruleTest/runner";
import type { RuleTestEvent } from "@/server/ruleTest/types";

const SECRET = "sk-rule-test-secret-value";

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function chatOk(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "chatcmpl-1",
    object: "chat.completion",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: "hello" },
        finish_reason: "stop",
      },
    ],
    ...extra,
  };
}

function toolOk(): Record<string, unknown> {
  return {
    id: "chatcmpl-2",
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
              function: { name: "lookup", arguments: JSON.stringify({ city: "Paris" }) },
            },
          ],
        },
        finish_reason: "tool_calls",
      },
    ],
  };
}

function collect(): { events: RuleTestEvent[]; onEvent: (event: RuleTestEvent) => void } {
  const events: RuleTestEvent[] = [];
  return { events, onEvent: event => events.push(event) };
}

describe("runRuleTest", () => {
  it("sends identical outbound requests once and still scores every rule", async () => {
    let calls = 0;
    const bodies = new Set<string>();
    const fetchImpl: RuleTestFetch = (_url, init) => {
      calls += 1;
      bodies.add(init.body.toString("utf-8"));
      const parsed = JSON.parse(init.body.toString("utf-8")) as { tools?: unknown };
      return Promise.resolve(jsonResponse(200, parsed.tools ? toolOk() : chatOk()));
    };
    const { events, onEvent } = collect();
    const done = await runRuleTest(
      {
        modelId: "demo-model",
        variant: {
          id: "corp",
          name: "corp",
          baseUrl: "https://ai.corp.example/v1",
          providerType: "openai_chat",
        },
        includeWebSearch: false,
      },
      SECRET,
      { fetchImpl, onEvent, skipStreamCheck: true }
    );
    expect(done.type).toBe("done");
    // Probe + unique outbound bodies. Ten candidates times two cases would be 20 without dedupe.
    expect(calls).toBeLessThan(20);
    expect(bodies.size).toBe(calls);
    const caseEvents = events.filter(event => event.type === "case");
    expect(caseEvents.length).toBeGreaterThan(10);
    expect(JSON.stringify(events)).not.toContain(SECRET);
  });

  it("recommends MiniMax when only that rule sends reasoning_split", async () => {
    const fetchImpl: RuleTestFetch = (_url, init) => {
      const parsed = JSON.parse(init.body.toString("utf-8")) as {
        tools?: unknown;
        reasoning_split?: boolean;
      };
      if (parsed.reasoning_split !== true) {
        return Promise.resolve(jsonResponse(400, { error: { message: "thinking leaked" } }));
      }
      return Promise.resolve(
        jsonResponse(
          200,
          parsed.tools
            ? { ...toolOk(), base_resp: { status_code: 0 } }
            : chatOk({ base_resp: { status_code: 0 } })
        )
      );
    };
    const done = await runRuleTest(
      {
        modelId: "MiniMax-M3",
        variant: {
          id: "corp-mm",
          name: "corp-mm",
          baseUrl: "https://ai.corp.example/v1",
          providerType: "openai_chat",
        },
        includeWebSearch: false,
      },
      SECRET,
      { fetchImpl, skipStreamCheck: true }
    );
    expect(done.type).toBe("done");
    if (done.type === "done") {
      expect(done.outcome === "recommended" || done.outcome === "equivalent").toBe(true);
      const picked = done.rule === "auto" ? done.equivalentRules : [done.rule];
      expect(picked?.includes("minimax") || done.rule === "minimax").toBe(true);
      expect(done.rule).not.toBe("xai");
    }
  });

  it("stops on a 400 invalid API key without testing rules", async () => {
    let calls = 0;
    const fetchImpl: RuleTestFetch = () => {
      calls += 1;
      return Promise.resolve(
        jsonResponse(400, { error: { message: "Please pass a valid API key" } })
      );
    };
    const done = await runRuleTest(
      {
        modelId: "demo",
        variant: {
          id: "p",
          name: "p",
          baseUrl: "https://ai.corp.example/v1",
          providerType: "openai_chat",
        },
      },
      SECRET,
      { fetchImpl, skipStreamCheck: true }
    );
    expect(done).toMatchObject({ type: "done", outcome: "unreachable", reasons: ["auth"] });
    expect(calls).toBe(1);
  });

  it("stops on 401 without testing rules", async () => {
    let calls = 0;
    const fetchImpl: RuleTestFetch = () => {
      calls += 1;
      return Promise.resolve(jsonResponse(401, { error: "nope" }));
    };
    const done = await runRuleTest(
      {
        modelId: "demo",
        variant: {
          id: "p",
          name: "p",
          baseUrl: "https://ai.corp.example/v1",
          providerType: "openai_chat",
        },
      },
      SECRET,
      { fetchImpl, skipStreamCheck: true }
    );
    expect(done).toMatchObject({ type: "done", outcome: "unreachable" });
    expect(calls).toBe(1);
  });

  it("retries once after 429 and then continues", async () => {
    let calls = 0;
    const fetchImpl: RuleTestFetch = (_url, init) => {
      calls += 1;
      if (calls === 1) {
        return Promise.resolve(jsonResponse(429, { error: "slow" }, { "retry-after": "0" }));
      }
      const parsed = JSON.parse(init.body.toString("utf-8")) as { tools?: unknown };
      return Promise.resolve(jsonResponse(200, parsed.tools ? toolOk() : chatOk()));
    };
    const done = await runRuleTest(
      {
        modelId: "demo",
        variant: {
          id: "p",
          name: "p",
          baseUrl: "https://ai.corp.example/v1",
          providerType: "openai_chat",
        },
        includeWebSearch: false,
      },
      SECRET,
      { fetchImpl, skipStreamCheck: true }
    );
    expect(done.type).toBe("done");
    expect(calls).toBeGreaterThan(1);
  });

  it("marks a cancelled run unreachable", async () => {
    const abort = new AbortController();
    abort.abort();
    const fetchImpl: RuleTestFetch = () => Promise.resolve(jsonResponse(200, chatOk()));
    const done = await runRuleTest(
      {
        modelId: "demo",
        variant: {
          id: "p",
          name: "p",
          baseUrl: "https://ai.corp.example/v1",
          providerType: "openai_chat",
        },
      },
      SECRET,
      { fetchImpl, signal: abort.signal, skipStreamCheck: true }
    );
    expect(done).toMatchObject({ type: "done", outcome: "unreachable" });
  });

  it("honors the upstream request cap", async () => {
    let calls = 0;
    const fetchImpl: RuleTestFetch = (_url, init) => {
      calls += 1;
      const parsed = JSON.parse(init.body.toString("utf-8")) as { tools?: unknown };
      return Promise.resolve(jsonResponse(200, parsed.tools ? toolOk() : chatOk()));
    };
    await runRuleTest(
      {
        modelId: "demo",
        variant: {
          id: "p",
          name: "p",
          baseUrl: "https://ai.corp.example/v1",
          providerType: "openai_chat",
        },
        includeWebSearch: false,
      },
      SECRET,
      { fetchImpl, skipStreamCheck: true, maxUpstream: 3 }
    );
    expect(calls).toBeLessThanOrEqual(3);
  });

  it("marks xAI and Azure search as needing Responses on openai_chat without sending", async () => {
    const fetchImpl: RuleTestFetch = (_url, init) => {
      const parsed = JSON.parse(init.body.toString("utf-8")) as { tools?: unknown };
      return Promise.resolve(jsonResponse(200, parsed.tools ? toolOk() : chatOk()));
    };
    const { events, onEvent } = collect();
    await runRuleTest(
      {
        modelId: "grok-4.7",
        variant: {
          id: "chat-only",
          name: "chat-only",
          baseUrl: "https://api.grok.com/v1",
          providerType: "openai_chat",
        },
        includeWebSearch: true,
      },
      SECRET,
      { fetchImpl, onEvent, skipStreamCheck: true }
    );
    const skipped = events.filter(
      event => event.type === "case" && event.reason === "needs_responses"
    );
    expect(skipped.length).toBeGreaterThan(0);
    expect(skipped.every(event => event.type === "case" && event.status === "unsupported")).toBe(
      true
    );
  });

  it("returns no_match when every rule is rejected", async () => {
    const fetchImpl: RuleTestFetch = () =>
      Promise.resolve(jsonResponse(400, { error: { message: "bad" } }));
    const done = await runRuleTest(
      {
        modelId: "demo",
        variant: {
          id: "p",
          name: "p",
          baseUrl: "https://ai.corp.example/v1",
          providerType: "openai_chat",
        },
        includeWebSearch: false,
      },
      SECRET,
      { fetchImpl, skipStreamCheck: true }
    );
    expect(done).toMatchObject({ type: "done", outcome: "no_match" });
  });
});
