/* eslint-disable @typescript-eslint/naming-convention */
// API response fields use snake_case (prompt_tokens, input_tokens, etc.)

import { dbRowToLog, dbRowToLogWithoutBody } from "@/database/shared-utils";
import { describe, it, expect, vi } from "vitest";
import {
  extractTokenUsage,
  ResponseLogger,
} from "../../../packages/core/src/server/responseLogger";

describe("server: responseLogger token usage extraction", () => {
  it("extracts longcat mixed usage fields with zero placeholders", () => {
    const body = JSON.stringify({
      usage: {
        effectiveCachedTokens: 56320,
        completion_tokens: 127,
        prompt_tokens: 56836,
        total_tokens: 56963,
        completion_tokens_details: {
          reasoning_tokens: 32,
        },
        prompt_tokens_details: {
          cached_tokens: 56320,
          audio_tokens: 0,
          image_tokens: 0,
          video_tokens: 0,
          text_tokens: 0,
        },
        cache_write_tokens: 0,
        cache_read_tokens: 0,
        input_tokens: 0,
        output_tokens: 0,
        output_tokens_details: null,
        cached_tokens: 0,
      },
    });

    expect(extractTokenUsage(body)).toEqual({
      inputTokens: 56836,
      outputTokens: 127,
      cacheTokens: 56320,
    });
  });

  it("extracts OpenAI Responses usage including cached tokens", () => {
    const body = JSON.stringify({
      usage: {
        input_tokens: 1200,
        output_tokens: 340,
        total_tokens: 1540,
        input_tokens_details: {
          cached_tokens: 800,
        },
        output_tokens_details: {
          reasoning_tokens: 120,
        },
      },
    });

    expect(extractTokenUsage(body)).toEqual({
      inputTokens: 1200,
      outputTokens: 340,
      cacheTokens: 800,
    });
  });

  it("extracts OpenAI Chat usage", () => {
    const body = JSON.stringify({
      usage: {
        prompt_tokens: 100,
        completion_tokens: 50,
        total_tokens: 150,
        prompt_tokens_details: {
          cached_tokens: 25,
        },
      },
    });

    expect(extractTokenUsage(body)).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      cacheTokens: 25,
    });
  });

  it("extracts Anthropic usage from message envelope", () => {
    const body = JSON.stringify({
      message: {
        usage: {
          input_tokens: 90,
          output_tokens: 40,
          cache_read_input_tokens: 30,
        },
      },
    });

    expect(extractTokenUsage(body)).toEqual({
      inputTokens: 120,
      outputTokens: 40,
      cacheTokens: 30,
    });
  });

  it("adds Anthropic cache creation back into total prompt input", () => {
    const body = JSON.stringify({
      usage: {
        input_tokens: 3,
        output_tokens: 894,
        cache_read_input_tokens: 100114,
        cache_creation_input_tokens: 63,
      },
    });

    expect(extractTokenUsage(body)).toEqual({
      inputTokens: 100180,
      outputTokens: 894,
      cacheTokens: 100114,
    });
  });

  it("extracts Anthropic top-level usage as total prompt input", () => {
    const body = JSON.stringify({
      usage: {
        input_tokens: 100,
        output_tokens: 50,
        cache_read_input_tokens: 400,
      },
    });

    expect(extractTokenUsage(body)).toEqual({
      inputTokens: 500,
      outputTokens: 50,
      cacheTokens: 400,
    });
  });

  it("accumulates usage from SSE chunks", () => {
    const body = [
      'data: {"choices":[{"delta":{"content":"hi"}}]}',
      'data: {"usage":{"prompt_tokens":0,"completion_tokens":0,"total_tokens":0}}',
      'data: {"usage":{"prompt_tokens":200,"completion_tokens":80,"total_tokens":280,"prompt_tokens_details":{"cached_tokens":60}}}',
      "data: [DONE]",
    ].join("\n");

    expect(extractTokenUsage(body)).toEqual({
      inputTokens: 200,
      outputTokens: 80,
      cacheTokens: 60,
    });
  });

  it("returns zeros when all usage fields are explicitly zero", () => {
    const body = JSON.stringify({
      usage: {
        prompt_tokens: 0,
        completion_tokens: 0,
        input_tokens: 0,
        output_tokens: 0,
        prompt_tokens_details: {
          cached_tokens: 0,
        },
        input_tokens_details: {
          cached_tokens: 0,
        },
        cache_read_input_tokens: 0,
        effectiveCachedTokens: 0,
      },
    });

    expect(extractTokenUsage(body)).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      cacheTokens: 0,
    });
  });
});

describe("response usage compatibility", () => {
  const usage = {
    input_tokens: 112018,
    output_tokens: 84,
    input_tokens_details: { cached_tokens: 111393 },
    output_tokens_details: { reasoning_tokens: 32 },
    total_tokens: 112102,
  };
  const expected = { inputTokens: 112018, outputTokens: 84, cacheTokens: 111393 };
  const completed = { type: "response.completed", response: { object: "response", usage } };

  it("extracts nested final Responses usage without counting reasoning or cache twice", () => {
    const body = [
      ": heartbeat",
      "event: response.created",
      'data: {"response":{"usage":null}}',
      "",
      "event: response.completed",
      `data: ${JSON.stringify(completed)}`,
      "",
      "data: [DONE]",
    ].join("\n");
    expect(extractTokenUsage(body)).toEqual(expected);
    expect(extractTokenUsage(JSON.stringify(completed))).toEqual(expected);
  });

  it("handles compact SSE, CRLF, comments, malformed frames and multi-line data", () => {
    const stream = [
      "  data:broken",
      "data:null",
      "",
      ":ping",
      "event:response.incomplete",
      ' data:{"response":{',
      `data:"usage":${JSON.stringify(usage)}}}`,
      "",
      "data:[DONE]",
    ].join("\r\n");
    expect(extractTokenUsage(stream)).toEqual(expected);
  });

  it("keeps partial cumulative Anthropic counters and ignores zero placeholders", () => {
    const stream = [
      {
        type: "message_start",
        message: {
          usage: {
            input_tokens: 9,
            cache_read_input_tokens: 100,
            cache_creation_input_tokens: 3,
            output_tokens: 1,
          },
        },
      },
      { type: "message_delta", usage: { input_tokens: 9, output_tokens: 20 } },
      {
        type: "message_delta",
        usage: { input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 21 },
      },
    ];
    expect(
      extractTokenUsage(stream.map(event => `data:${JSON.stringify(event)}`).join("\n"))
    ).toEqual({ inputTokens: 112, outputTokens: 21, cacheTokens: 100 });
  });

  it.each([
    { data: completed },
    { delta: { usage } },
    { usage: { input_tokens: 112018, output_tokens: 84, cache_tokens: 111393 } },
    {
      metadata: {
        usage: {
          inputTokens: 112018,
          outputTokens: 84,
          cacheReadInputTokens: 111393,
          totalTokens: 112102,
        },
      },
    },
    { response: { object: "response", usage: { ...usage, cache_read_input_tokens: 111393 } } },
    { result: { usage } },
    {
      usage: {
        prompt_tokens: 0,
        input_tokens: "112018",
        completion_tokens: 84,
        prompt_cache_hit_tokens: 111393,
      },
    },
    {
      usage: {
        inputTokens: 112018,
        outputTokens: "84",
        inputTokensDetails: { cachedTokens: "111393" },
      },
    },
    {
      usageMetadata: {
        promptTokenCount: 112018,
        candidatesTokenCount: 64,
        thoughtsTokenCount: 20,
        cachedContentTokenCount: 111393,
      },
    },
    {
      usage_metadata: {
        prompt_token_count: 112018,
        candidates_token_count: 84,
        cached_content_token_count: 111393,
      },
    },
  ])("normalizes known wrapper and provider aliases %#", value => {
    expect(extractTokenUsage(JSON.stringify(value))).toEqual(expected);
  });

  it("accepts NDJSON and arrays of stream snapshots without summing repeated usage", () => {
    const events = [
      { usage: { prompt_tokens: 112018, cached_tokens: 111393 } },
      { usage: { completion_tokens: 9 } },
      { usage: { completion_tokens: 84 } },
    ];
    expect(extractTokenUsage(JSON.stringify(events))).toEqual(expected);
    expect(extractTokenUsage(events.map(item => JSON.stringify(item)).join("\n"))).toEqual(
      expected
    );
  });

  it("does not read arbitrary content, malformed counters or generated tool payloads", () => {
    expect(
      extractTokenUsage(
        JSON.stringify({
          output: [{ usage }],
          choices: [{ message: { content: JSON.stringify({ usage }) } }],
          usage: { input_tokens: -1, completion_tokens: "12xyz", cached_tokens: 1.3 },
        })
      )
    ).toEqual({});
    expect(extractTokenUsage("data:null\n\ndata: {oops\ndata:[DONE]")).toEqual({});
    expect(extractTokenUsage(undefined)).toEqual({});
  });

  it("merges converted and upstream counters independently before explicit overrides", () => {
    const updateLogCompleted = vi.fn();
    const logger = new ResponseLogger({
      enabled: true,
      logsEnabled: true,
      updateLogCompleted,
    });
    const body = JSON.stringify({ usage: { prompt_tokens: 112018, completion_tokens: 0 } });
    const upstream =
      'data:{"response":{"usage":{"input_tokens":2,"output_tokens":84,"cached_tokens":111393}}}';
    logger.logResponse("id", 12, 200, [Buffer.from(body)], undefined, upstream);
    expect(updateLogCompleted.mock.calls[0].slice(7, 10)).toEqual([112018, 84, 111393]);
    logger.logResponse("id", 12, 200, [Buffer.from(body)], undefined, upstream, undefined, {
      cacheTokens: 0,
    });
    expect(updateLogCompleted.mock.calls[1].slice(7, 10)).toEqual([112018, 84, 0]);
  });

  it("recovers missing historical detail counters without replacing stored values or scanning list bodies", () => {
    const row = {
      id: 1,
      path: "/responses",
      response_body: Buffer.from(`data: ${JSON.stringify(completed)}`),
      input_tokens: null,
      output_tokens: 0,
      cache_tokens: null,
    };
    expect(dbRowToLog(row)).toMatchObject({ ...expected, outputTokens: 0 });
    expect(dbRowToLogWithoutBody(row).inputTokens).toBeNull();
    expect(row.input_tokens).toBeNull();
  });
});
