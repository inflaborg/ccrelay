/* eslint-disable @typescript-eslint/naming-convention -- OpenAI wire fields */
/** The normal Chat pipeline handles aliases, tool filtering and client conversion first. */
import type {
  OpenAIMessageRequest,
  OpenAIMessage,
  OpenAIFunctionTool,
} from "../anthropic-to-openai-chat-request";
import { getSignature } from "./signatures";

type Part = Record<string, unknown>;
type Content = { role: "user" | "model"; parts: Part[] };
type Chat = OpenAIMessageRequest & {
  extra_body?: {
    google?: {
      thinking_config?: {
        thinking_level?: string;
        thinking_budget?: number;
        include_thoughts?: boolean;
      };
    };
  };
  response_format?: { type?: string; json_schema?: { schema?: object } };
};

function contentParts(content: OpenAIMessage["content"]): Part[] {
  if (typeof content === "string") {
    return content ? [{ text: content }] : [];
  }
  if (!Array.isArray(content)) {
    return [];
  }
  const parts: Part[] = [];
  for (const item of content) {
    if (item.type === "text" && item.text) {
      parts.push({ text: item.text });
    }
    if (item.type === "image_url") {
      const url = item.image_url.url;
      const match = /^data:(image\/[\w.+-]+);base64,/i.exec(url);
      if (match) {
        parts.push({ inlineData: { mimeType: match[1], data: url.slice(match[0].length) } });
      } else if (/^(https|gs):\/\//i.test(url)) {
        parts.push({ fileData: { fileUri: url, mimeType: item.media_type } });
      } else {
        throw new Error("Unsupported Gemini image URL");
      }
    }
  }
  return parts;
}

function toContents(messages: OpenAIMessage[], providerId: string, model: string) {
  const system: Part[] = [];
  const contents: Content[] = [];
  const calls = new Map<string, string>();
  for (const msg of messages) {
    const role = msg.role === "assistant" ? "model" : "user";
    let parts = contentParts(msg.content);
    if (msg.role === "system" || msg.role === "developer") {
      system.push(...parts);
      continue;
    }
    if (msg.role === "tool") {
      const id = msg.tool_call_id;
      const name = id && calls.get(id);
      if (!name) {
        throw new Error("Gemini tool result is missing the matching tool call");
      }
      parts = [{ functionResponse: { name, id, response: { output: msg.content } } }];
    }
    for (const tool of msg.tool_calls ?? []) {
      const { id, function: fn } = tool;
      calls.set(id, fn.name);
      const extra = (tool as { extra_content?: { google?: { thought_signature?: string } } })
        .extra_content;
      const signature = getSignature(providerId, model, id) ?? extra?.google?.thought_signature;
      const args: unknown = JSON.parse(fn.arguments || "{}");
      parts.push({ functionCall: { name: fn.name, id, args }, thoughtSignature: signature });
    }
    if (!parts.length) {
      continue;
    }
    const last = contents[contents.length - 1];
    if (last?.role === role) {
      last.parts.push(...parts);
    } else {
      contents.push({ role, parts });
    }
  }
  return { contents, systemInstruction: system.length ? { parts: system } : undefined };
}

function toolOptions(chat: Chat) {
  const declarations = chat.tools
    ?.filter((tool): tool is OpenAIFunctionTool => tool.type === "function" && "function" in tool)
    .map(({ function: fn }) => ({
      name: fn.name,
      description: fn.description,
      parametersJsonSchema: fn.parameters,
    }));
  if (!declarations?.length) {
    return {};
  }
  const choice = chat.tool_choice;
  const name =
    typeof choice === "object" && choice?.type === "function" && "function" in choice
      ? choice.function.name
      : undefined;
  const mode = choice === "none" ? "NONE" : choice === "required" || name ? "ANY" : "AUTO";
  return {
    tools: [{ functionDeclarations: declarations }],
    toolConfig: {
      functionCallingConfig: { mode, allowedFunctionNames: name ? [name] : undefined },
    },
  };
}

export function toGoogleRequest(providerId: string, body: Buffer) {
  const chat = JSON.parse(body.toString("utf8")) as Chat;
  const model = chat.model?.replace(/^(?:google|models)\//, "");
  if (!/^gemini-[a-zA-Z0-9._-]+$/.test(model)) {
    throw new Error("Expected a Gemini model ID");
  }
  const action = chat.stream ? "streamGenerateContent" : "generateContent";
  const thinking = chat.extra_body?.google?.thinking_config;
  const format = chat.response_format;
  const json = format?.type === "json_object" || format?.type === "json_schema";
  const request = {
    ...toContents(chat.messages, providerId, model),
    ...toolOptions(chat),
    generationConfig: {
      maxOutputTokens: chat.max_completion_tokens ?? chat.max_tokens,
      temperature: chat.temperature,
      topP: chat.top_p,
      stopSequences: typeof chat.stop === "string" ? [chat.stop] : chat.stop,
      responseMimeType: json ? "application/json" : undefined,
      responseJsonSchema: format?.json_schema?.schema,
      thinkingConfig: thinking
        ? {
            thinkingLevel: thinking.thinking_level?.toUpperCase(),
            thinkingBudget: thinking.thinking_budget,
            includeThoughts: thinking.include_thoughts,
          }
        : undefined,
    },
  };
  return {
    path: `/models/${model}:${action}`,
    query: chat.stream ? "?alt=sse" : "",
    body: Buffer.from(JSON.stringify(request)),
  };
}
