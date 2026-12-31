/* eslint-disable @typescript-eslint/naming-convention -- OpenAI wire fields */
import { randomUUID } from "crypto";
import type { IncomingMessage } from "http";
import { Readable } from "stream";
import { StringDecoder } from "string_decoder";
import { rememberSignature } from "./signatures";

interface GeminiPart {
  thought?: boolean;
  text?: string;
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: object };
}
interface GeminiReply {
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    totalTokenCount?: number;
    cachedContentTokenCount?: number;
  };
  error?: { message?: string; status?: string };
}

/** Normalize native JSON and SSE to Chat once, before CCRelay's existing client adapters. */
class GoogleChatReply {
  private readonly id = `chatcmpl-${randomUUID()}`;
  private readonly created = Math.floor(Date.now() / 1000);
  private nextTool = 0;
  private started = false;
  finished = false;
  constructor(
    private readonly providerId: string,
    private readonly model: string
  ) {}

  convert(reply: GeminiReply, streaming: boolean) {
    if (reply.error) {
      throw new Error("Google AI Platform returned an error while generating");
    }
    const candidate = reply.candidates?.[0];
    if (!candidate && !reply.promptFeedback?.blockReason && !(streaming && reply.usageMetadata)) {
      throw new Error("Unexpected Google AI Platform response");
    }
    const tools = [];
    let text = "",
      thought = "";
    for (const part of candidate?.content?.parts ?? []) {
      if (part.thought) {
        thought += part.text ?? "";
      } else {
        text += part.text ?? "";
      }
      const call = part.functionCall;
      if (call) {
        const id = call.id || `call_${randomUUID().replace(/-/g, "")}`;
        const signature = part.thoughtSignature;
        if (signature) {
          rememberSignature(this.providerId, this.model, id, signature);
        }
        tools.push({
          id,
          type: "function",
          index: streaming ? this.nextTool : undefined,
          function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
          extra_content: signature ? { google: { thought_signature: signature } } : undefined,
        });
        this.nextTool++;
      }
    }
    const reason = candidate?.finishReason ?? reply.promptFeedback?.blockReason;
    const finish =
      reason === "MAX_TOKENS"
        ? "length"
        : reason === "STOP"
          ? this.nextTool
            ? "tool_calls"
            : "stop"
          : reason
            ? "content_filter"
            : null;
    const signature = tools[0]?.extra_content?.google.thought_signature;
    const msg = {
      ...(streaming && signature ? { thinking: { signature } } : {}),
      role: this.started ? undefined : "assistant",
      content: text || (streaming ? undefined : null),
      reasoning_content: thought || undefined,
      tool_calls: tools.length ? tools : undefined,
    };
    this.started = true;
    if (finish) {
      this.finished = true;
    }
    const u = reply.usageMetadata;
    const prompt = u?.promptTokenCount ?? 0;
    const completion = (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0);
    return {
      id: this.id,
      object: streaming ? "chat.completion.chunk" : "chat.completion",
      created: this.created,
      model: this.model,
      choices: [{ index: 0, [streaming ? "delta" : "message"]: msg, finish_reason: finish }],
      usage:
        u?.totalTokenCount !== undefined
          ? {
              prompt_tokens: prompt,
              completion_tokens: completion,
              total_tokens: u.totalTokenCount,
              prompt_tokens_details: { cached_tokens: u.cachedContentTokenCount ?? 0 },
              completion_tokens_details: { reasoning_tokens: u.thoughtsTokenCount ?? 0 },
            }
          : undefined,
    };
  }
}

async function* chatBody(upstream: UpstreamResponse, reply: GoogleChatReply, streaming: boolean) {
  const decoder = new StringDecoder("utf8");
  let pending = "";
  for await (const chunk of upstream as AsyncIterable<Buffer>) {
    pending += decoder.write(chunk);
    if (!streaming) {
      continue;
    }
    const frames = pending.split(/\r?\n\r?\n/);
    pending = frames.pop() ?? "";
    for (const frame of frames) {
      const payload = frame
        .split(/\r?\n/)
        .filter(line => line.startsWith("data:"))
        .map(line => line.slice(5).trimStart())
        .join("\n");
      if (!payload || payload === "[DONE]") {
        continue;
      }
      const chat = reply.convert(JSON.parse(payload) as GeminiReply, true);
      yield Buffer.from(`data: ${JSON.stringify(chat)}\n\n`);
    }
  }
  pending += decoder.end();
  if (!streaming) {
    yield Buffer.from(JSON.stringify(reply.convert(JSON.parse(pending) as GeminiReply, false)));
    return;
  }
  if (!reply.finished) {
    throw new Error("Incomplete Gemini stream");
  }
  yield Buffer.from("data: [DONE]\n\n");
}

export type UpstreamResponse = Readable & Pick<IncomingMessage, "statusCode" | "headers">;
export function asChatResponse(
  upstream: UpstreamResponse,
  providerId: string,
  model: string
): UpstreamResponse {
  if (upstream.statusCode !== 200) {
    return upstream;
  }
  const headers = { ...upstream.headers };
  delete headers["content-length"];
  const streaming = headers["content-type"]?.includes("text/event-stream") ?? false;
  const body = Readable.from(
    chatBody(upstream, new GoogleChatReply(providerId, model), streaming),
    { objectMode: false }
  );
  return Object.assign(body, { headers, statusCode: upstream.statusCode });
}
