import { LEGACY_BODY_CUTOFF } from "@ccrelay/shared/logRequest";

/** Older versions saved the first N bytes of JSON plus a non-JSON suffix. Only
 * recover those marked prefixes. Never infer missing values, or alter the raw tab. */
export function parseStoredRequest(raw: string): unknown {
  const marker = LEGACY_BODY_CUTOFF.exec(raw);
  if (!marker) return JSON.parse(raw);

  const source = raw.slice(0, marker.index);
  const close: string[] = [];
  let inString = false;
  let valueString = false;
  let end = 0;
  let suffix = "";
  // `end` is a position where we can close all currently open containers.
  // A cut inside a key, escape, number or literal must not fabricate a field.
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (inString) {
      if (c === "\\") {
        i += source[i + 1] === "u" ? 5 : 1;
      } else if (c === '"') {
        inString = false;
      }
      if (valueString && i < source.length) end = i + 1;
    } else if (c === '"') {
      inString = true;
      let prev = i - 1;
      while (prev >= 0 && /\s/.test(source[prev])) prev--;
      valueString = source[prev] === ":" || close[close.length - 1] === "]";
      if (valueString) end = i + 1;
    } else if (c === "{" || c === "[") {
      close.push(c === "{" ? "}" : "]");
      end = i + 1;
    } else if (c === "}" || c === "]") {
      if (close.pop() !== c) return undefined;
      end = i + 1;
    } else if (c === ",") {
      end = i;
    }
  }
  if (inString && valueString) suffix = '…"';
  return JSON.parse(source.slice(0, end) + suffix + close.reverse().join(""));
}
