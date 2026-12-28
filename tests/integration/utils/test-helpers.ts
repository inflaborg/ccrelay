/**
 * Test helpers for integration tests
 */

/* eslint-disable @typescript-eslint/naming-convention -- Anthropic SSE field names */

/**
 * Create an SSE chunk
 */
export function createSSEChunk(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Create SSE chunks for a complete streaming response
 */
export function createSSEStreamChunks(
  content: string,
  options: { model?: string; messageId?: string } = {}
): string[] {
  const model = options.model ?? "claude-3-sonnet-20240229";
  const messageId = options.messageId ?? "msg_test123";

  return [
    createSSEChunk("message_start", {
      type: "message_start",
      message: {
        id: messageId,
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
      },
    }),
    createSSEChunk("content_block_start", {
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "" },
    }),
    createSSEChunk("content_block_delta", {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: content },
    }),
    createSSEChunk("content_block_stop", {
      type: "content_block_stop",
      index: 0,
    }),
    createSSEChunk("message_delta", {
      type: "message_delta",
      delta: { stop_reason: "end_turn" },
    }),
    createSSEChunk("message_stop", {
      type: "message_stop",
    }),
  ];
}
