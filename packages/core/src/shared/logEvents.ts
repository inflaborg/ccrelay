/** Decode stored response events for both the metrics writer and the log viewer. */
export type LogObject = Record<string, unknown>;

export function asLogObject(value: unknown): LogObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as LogObject)
    : undefined;
}

function payload(text: string, event: string): LogObject | undefined {
  if (!text.startsWith("{")) {
    return undefined;
  }
  try {
    const data = asLogObject(JSON.parse(text));
    if (data && event && !data.type) {
      data.type = event;
    }
    return data;
  } catch {
    return undefined;
  }
}

/** Handle standard multiline SSE, gateways with no blank separators, and JSON lines.
 * A bad frame, heartbeat or [DONE] must not hide subsequent usage events. */
export function* logEvents(body: string): Generator<LogObject> {
  let event = "";
  let parts: string[] = [];
  function* flush() {
    if (parts.length > 0) {
      const data = payload(parts.join("\n"), event);
      if (data) {
        yield data;
      } else if (parts.length > 1) {
        for (const part of parts) {
          const item = payload(part, event);
          if (item) {
            yield item;
          }
        }
      }
    }
    parts = [];
    event = "";
  }
  for (const raw of body.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("event:")) {
      yield* flush();
      if (line) {
        event = line.slice(6).trim();
      }
    } else if (line.startsWith("data:")) {
      const part = line.slice(5).trimStart();
      if (part === "[DONE]") {
        yield* flush();
      } else if (part) {
        parts.push(part);
      }
    } else if (line.startsWith("{")) {
      const data = payload(line, event);
      if (data) {
        yield data;
      }
    }
  }
  yield* flush();
}
