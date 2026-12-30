/* eslint-disable @typescript-eslint/naming-convention -- wire field names */

import { describe, expect, it } from "vitest";
import {
  createResponsesToChatSseState,
  flushResponsesSseToChat,
  processResponsesSsePayloadToChat,
} from "@/converter/streaming/openai-responses-sse-to-chat";

function collect(payloads: Record<string, unknown>[]): string {
  const state = createResponsesToChatSseState("m");
  const parts: string[] = [];
  for (const payload of payloads) {
    parts.push(...processResponsesSsePayloadToChat(state, payload));
  }
  parts.push(...flushResponsesSseToChat(state));
  return parts.join("");
}

describe("Responses SSE to Chat SSE", () => {
  it("streams text, reasoning, and parallel tool calls", () => {
    const sse = collect([
      { type: "response.created", response: { id: "resp_1", model: "m" } },
      { type: "response.reasoning_summary_text.delta", delta: "why" },
      { type: "response.output_text.delta", delta: "Hi" },
      {
        type: "response.output_item.added",
        item: { type: "function_call", id: "fc_1", call_id: "call_1", name: "a" },
      },
      { type: "response.function_call_arguments.delta", item_id: "fc_1", delta: "{}" },
      {
        type: "response.output_item.added",
        item: { type: "function_call", id: "fc_2", call_id: "call_2", name: "b" },
      },
      {
        type: "response.completed",
        response: {
          status: "completed",
          usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 },
        },
      },
    ]);
    expect(sse).toContain('"content":"Hi"');
    expect(sse).toContain("reasoning_content");
    expect(sse).toContain('"name":"a"');
    expect(sse).toContain('"name":"b"');
    expect(sse).toContain("tool_calls");
    expect(sse).toContain("[DONE]");
  });

  it("emits an error event when the upstream stream fails", () => {
    const sse = collect([{ type: "error", error: { message: "boom" } }]);
    expect(sse).toContain("boom");
    expect(sse).toContain("[DONE]");
  });

  it("closes a stream that ends without response.completed", () => {
    const sse = collect([{ type: "response.output_text.delta", delta: "Hi" }]);
    expect(sse).toContain("[DONE]");
  });
});
