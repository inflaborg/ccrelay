import { asLogObject } from "../shared/logEvents";
import { REQUEST_PREVIEW_KEY } from "../shared/logRequest";
import { truncateLogBody } from "./shared-utils";

/** Only change oversized stored copies, never the actual upstream request. */
export function truncateLogRequest(body: string | undefined, maxBytes: number): string | undefined {
  if (
    !body ||
    maxBytes <= 0 ||
    body.length * 3 <= maxBytes ||
    Buffer.byteLength(body) <= maxBytes
  ) {
    return body;
  }
  try {
    const request = asLogObject(JSON.parse(body));
    if (request && !(REQUEST_PREVIEW_KEY in request)) {
      const field = ["messages", "input", "contents", "prompt"].find(
        key =>
          (Array.isArray(request[key]) || typeof request[key] === "string") &&
          request[key].length > 0
      );
      if (field) {
        const history = request[field];
        delete request[field];
        const preview = requestPreview(request, field, history, maxBytes);
        if (preview) {
          return preview;
        }
      }
    }
  } catch {
    // Non-JSON or deeply nested payloads still get the ordinary byte cap.
  }
  return truncateLogBody(body, maxBytes);
}

function requestPreview(
  metadata: Record<string, unknown>,
  field: string,
  history: unknown,
  maxBytes: number
): string | undefined {
  // Opaque payloads and huge tool results should not crowd out the conversation.
  const maxString = Math.floor(maxBytes / 4);
  function compact(this: Record<string, unknown>, key: string, value: unknown): unknown {
    if (typeof value !== "string" || value.length < 32) {
      return value;
    }
    if (
      key === "encrypted_content" ||
      key === "thoughtSignature" ||
      (key === "data" && (this.type === "base64" || this.mimeType || this.mime_type)) ||
      (value.startsWith("data:") && value.slice(0, 128).includes(";base64,"))
    ) {
      return "…[omitted]";
    }
    return truncateLogBody(value, maxString);
  }

  let header = JSON.stringify({ [REQUEST_PREVIEW_KEY]: true, ...metadata }, compact);
  // A large tool catalog can be bigger than the entire budget by itself.
  if (Buffer.byteLength(header) > maxBytes / 2) {
    header = JSON.stringify({ [REQUEST_PREVIEW_KEY]: true, model: metadata.model }, compact);
  }
  const prefix = `${header.slice(0, -1)},"${field}":`;
  if (!Array.isArray(history)) {
    const preview = `${prefix}${JSON.stringify(history, compact)}}`;
    return Buffer.byteLength(preview) <= maxBytes ? preview : undefined;
  }

  // Serialize each kept item once, newest first. Account for brackets and commas
  // in UTF-8 bytes rather than repeatedly stringifying the entire conversation.
  const items: string[] = [];
  let remaining = maxBytes - Buffer.byteLength(prefix) - 3;
  for (let i = history.length - 1; i >= 0; i--) {
    const item = JSON.stringify(history[i], compact);
    remaining -= Buffer.byteLength(item) + (items.length ? 1 : 0);
    if (remaining < 0) {
      break;
    }
    items.push(item);
  }
  return items.length ? `${prefix}[${items.reverse().join(",")}]}` : undefined;
}
