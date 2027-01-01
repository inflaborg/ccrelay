import { asLogObject, type LogObject } from "@ccrelay/shared/logEvents";
import { parseStoredRequest } from "./requestPrefix";
import { renderMessage } from "./requestAnalysis";

export interface Turn {
  label: string;
  markdown: string;
  id?: string;
  user: boolean;
}

export function timeline(raw: string): Turn[] {
  let obj: LogObject | undefined;
  try {
    obj = asLogObject(parseStoredRequest(raw));
  } catch {
    return [];
  }
  if (!obj) return [];
  const source = obj.messages ?? obj.input ?? obj.contents ?? obj.prompt;
  const items: unknown[] = Array.isArray(source) ? source : [source];
  const turns: Turn[] = [];
  const calls = new Map<string, Turn>();
  function append(value: unknown) {
    const part = asLogObject(value);
    const rendered = renderMessage(value);
    if (!rendered) return;
    const role = part?.role;
    const id = part?.call_id ?? part?.tool_call_id ?? part?.tool_use_id ?? part?.id;
    const result =
      role === "tool" ||
      part?.type === "tool_result" ||
      String(part?.type).endsWith("_call_output");
    const paired = result && typeof id === "string" ? calls.get(id) : undefined;
    if (paired) {
      paired.markdown += `\n\n${rendered}`;
      return;
    }
    const turn: Turn = {
      label: rendered.split("\n", 1)[0].replace(/^### /, "").replace(/`/g, "").slice(0, 80),
      markdown: rendered,
      user: role === "user" || typeof value === "string",
    };
    if (typeof id === "string") turn.id = id;
    if (turn.id && !result) calls.set(turn.id, turn);
    turns.push(turn);
  }
  for (const item of items) {
    const obj = asLogObject(item);
    if (!obj) {
      append(item);
      continue;
    }
    if (Array.isArray(obj.tool_calls)) {
      append({ ...obj, tool_calls: undefined });
      for (const call of obj.tool_calls) append({ ...asLogObject(call), type: "function_call" });
    } else if (
      Array.isArray(obj.content) &&
      obj.content.some(p => ["tool_use", "tool_result"].includes(String(asLogObject(p)?.type)))
    ) {
      for (const part of obj.content) {
        if (["tool_use", "tool_result"].includes(String(asLogObject(part)?.type))) append(part);
        else append({ ...obj, content: [part] });
      }
    } else append(item);
  }
  return turns;
}

/** Compare structured top-level fields, avoiding quadratic line diffs on large agent histories. */
export function requestDiff(before: string, after: string) {
  const a = asLogObject(parseStoredRequest(before)),
    b = asLogObject(parseStoredRequest(after));
  if (!a || !b) throw new Error("Invalid request");
  const changes = [];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const from = Object.prototype.hasOwnProperty.call(a, key)
      ? JSON.stringify(a[key], null, 2)
      : undefined;
    const to = Object.prototype.hasOwnProperty.call(b, key)
      ? JSON.stringify(b[key], null, 2)
      : undefined;
    if (from !== to) changes.push({ key, from, to });
  }
  return changes;
}
