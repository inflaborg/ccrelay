import { asLogObject, type LogObject } from "@ccrelay/shared/logEvents";
import { isRequestPreview } from "@ccrelay/shared/logRequest";
import { parseStoredRequest } from "./requestPrefix";

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Tool output often contains Markdown of its own, including triple backticks. */
function block(content: string, language: string) {
  let length = 3;
  for (const match of content.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1);
  const fence = "`".repeat(length);
  return `${fence}${language}\n${content}\n${fence}`;
}

function argumentsBlock(value: unknown) {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return block(text(value), "text");
    }
  }
  return block(JSON.stringify(value ?? {}, null, 2), "json");
}

/** Don't dump binary attachments or opaque reasoning/signature blobs into Markdown. */
function partText(value: unknown): string {
  const part = asLogObject(value);
  if (!part) return text(value);
  if (["image", "image_url", "input_image", "output_image"].includes(text(part.type)))
    return "*[Image Attached]*";
  if (
    part.inlineData ||
    part.inline_data ||
    part.file_data ||
    part.fileData ||
    ["input_file", "file", "document", "input_audio"].includes(text(part.type))
  )
    return "*[File Attached]*";
  return text(part.text) || text(part.input_text) || text(part.output_text) || text(part.refusal);
}

function toolCall(call: LogObject): string {
  const fn = asLogObject(call.function) ?? call;
  const name = text(fn.name) || text(fn.type) || "function";
  return `### Tool Use: \`${name}\`\n\n${argumentsBlock(fn.arguments ?? fn.input ?? fn.args ?? fn.action)}`;
}

function toolResult(output: unknown): string {
  const result = list(output)
    .map(item => {
      const part = asLogObject(item);
      return partText(item) || (part?.encrypted_content ? "" : JSON.stringify(item));
    })
    .join("\n");
  return `### Tool Result\n\n${block(result, "text")}`;
}

function renderPart(value: unknown): string {
  const part = asLogObject(value);
  if (!part) return text(value);
  const type = text(part.type);
  if (type === "reasoning" || type === "thinking") {
    const summary = list(part.summary ?? part.content ?? part.thinking)
      .map(partText)
      .filter(Boolean)
      .join("\n");
    return summary ? `### Reasoning\n\n${summary}` : "";
  }
  const call = asLogObject(part.functionCall ?? part.function_call);
  if (call) return toolCall(call);
  const result = asLogObject(part.functionResponse ?? part.function_response);
  if (result) return toolResult(result.response);
  if (type === "tool_use" || type === "server_tool_use" || type.endsWith("_call"))
    return toolCall(part);
  if (type.endsWith("_call_output") || type.endsWith("tool_result"))
    return toolResult(part.output ?? part.content);
  return partText(part);
}

export function renderMessage(value: unknown): string {
  const item = asLogObject(value);
  if (!item) return text(value) ? `### User\n\n${value}` : "";
  const role = text(item.role);
  if (role === "tool" || role === "function") return toolResult(item.content);
  if (!role && !item.content && !item.parts) return renderPart(item);
  if (item.type === "reasoning" || item.type === "tool_result") return renderPart(item);

  const parts = list(item.content ?? item.parts ?? item.text)
    .map(renderPart)
    .filter(Boolean);
  for (const call of list(item.tool_calls ?? item.function_call)) {
    const fn = asLogObject(call);
    if (fn) parts.push(toolCall(fn));
  }
  if (!parts.length) return "";
  const label =
    role === "model" ? "Assistant" : role ? role[0].toUpperCase() + role.slice(1) : "User";
  return `### ${label}\n\n${parts.join("\n\n")}`;
}

function renderTools(tools: unknown, prefix = ""): string {
  const sections: string[] = [];
  for (const item of list(tools)) {
    const tool = asLogObject(item);
    if (!tool) continue;
    const fn = asLogObject(tool.function) ?? tool;
    const name = text(fn.name) || text(tool.type);
    if (name) sections.push(`### \`${prefix}${name}\``);
    if (text(fn.description)) sections.push(text(fn.description));
    const schema = fn.input_schema ?? fn.inputSchema ?? fn.parameters ?? fn.parametersJsonSchema;
    if (schema) sections.push(`**Input Schema:**\n${argumentsBlock(schema)}`);
    const members = tool.tools ?? tool.functionDeclarations ?? tool.function_declarations;
    if (Array.isArray(members))
      sections.push(renderTools(members, name ? `${prefix}${name}.` : prefix));
  }
  return sections.join("\n\n").trim();
}

function renderConversation(obj: LogObject): string {
  const sections: string[] = [];
  const system = obj.system ?? obj.systemInstruction ?? obj.system_instruction;
  const instructions = list(asLogObject(system)?.parts ?? system)
    .map(partText)
    .filter(Boolean);
  if (instructions.length)
    sections.push(`### System\n\n> ${instructions.join("\n").replace(/\n/g, "\n> ")}`);
  if (text(obj.instructions)) sections.push(`### Instructions\n\n${obj.instructions}`);
  for (const items of [obj.messages, obj.input, obj.contents, obj.prompt]) {
    const messages = list(items).map(renderMessage).filter(Boolean);
    if (messages.length) {
      sections.push(messages.join("\n\n"));
      break;
    }
  }
  return sections.join("\n\n").trim();
}

/** Prefer a complete original over a truncated conversion. Only attempt prefix
 * recovery when there is no intact copy of the requested information. */
export function analyzeLogRequest(body?: string, original?: string) {
  let markdown = "";
  let tools = "";
  let parsed = false;
  let partial = false;
  const candidates = Array.from(new Set([body, original]))
    .filter((raw): raw is string => !!raw)
    .map(raw => ({ raw, preview: isRequestPreview(raw) }))
    .sort((a, b) => Number(a.preview) - Number(b.preview));
  for (const { raw, preview } of candidates) {
    if (markdown && (tools || preview)) break;
    try {
      const obj = asLogObject(parseStoredRequest(raw));
      if (!obj) continue;
      parsed = true;
      if (!tools) tools = renderTools(obj.tools ?? obj.functions);
      if (!markdown) {
        markdown = renderConversation(obj);
        partial = preview;
      }
    } catch {
      // Malformed JSON from one side of the conversion must not hide the other.
    }
  }
  if (!markdown && candidates.some(c => c.preview)) partial = true;
  const fallback = partial
    ? ""
    : !parsed && candidates.length
      ? "*Failed to parse content into markdown.*"
      : "*No parseable content found.*";
  return {
    markdown: markdown || fallback,
    tools: tools || null,
    ...(partial && { partial: true }),
  };
}
