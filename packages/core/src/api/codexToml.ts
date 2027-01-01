import { parseTOML, type AST } from "toml-eslint-parser";

export const PROVIDER_TABLE = "model_providers.ccrelay";
const topKeys = ["model", "model_provider", "model_catalog_json"];
const providerKeys = ["base_url", "name", "experimental_bearer_token"];
export const managedKeys = [...topKeys, ...providerKeys];

/** Use source ranges, not stringify: comments, other profiles and multiline strings are user data. */
export function inspectToml(source: string) {
  const nodes = parseTOML(source, { tomlVersion: "1.1" }).body[0].body;
  const fields = new Map<string, AST.TOMLKeyValue>();
  const top: Record<string, string> = Object.create(null) as Record<string, string>;
  const sections: Record<string, Record<string, string>> = Object.create(null) as Record<
    string,
    Record<string, string>
  >;
  let provider: AST.TOMLTable | undefined;
  let topEnd = source.length;
  function index(node: AST.TOMLKeyValue, table: string) {
    if (node.key.keys.length !== 1) {
      return;
    }
    const k = node.key.keys[0];
    const key = k.type === "TOMLBare" ? k.name : k.value;
    const target = table ? sections[table] : top;
    target[key] =
      node.value.type === "TOMLValue" && node.value.kind === "string"
        ? node.value.value
        : source.slice(...node.value.range);
    if (
      (!table && topKeys.includes(key)) ||
      (table === PROVIDER_TABLE && providerKeys.includes(key))
    ) {
      fields.set(key, node);
    }
  }
  for (const node of nodes) {
    if (node.type === "TOMLKeyValue") {
      index(node, "");
    } else {
      topEnd = Math.min(topEnd, node.range[0]);
      if (
        node.kind !== "standard" ||
        node.resolvedKey.some(k => typeof k !== "string" || k.includes("."))
      ) {
        continue;
      }
      const name = node.resolvedKey.join(".");
      if (name === PROVIDER_TABLE) {
        provider = node;
      }
      sections[name] = Object.create(null) as Record<string, string>;
      for (const child of node.body) {
        index(child, name);
      }
    }
  }
  return { fields, top, sections, provider, topEnd };
}

/** Patches are raw TOML literals. undefined removes a previously inserted assignment. */
export function editToml(
  source: string,
  patch: Map<string, string | undefined>,
  removeEmptyProvider = false
): string {
  const { fields, provider, topEnd } = inspectToml(source);
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const edits: { start: number; end: number; value: string }[] = [];
  const top: string[] = [],
    local: string[] = [];
  function remove(start: number, end: number) {
    const tail = source.slice(end).match(/^[ \t]*\r?\n/);
    edits.push({ start, end: end + (tail?.[0].length ?? 0), value: "" });
  }
  for (const [key, value] of patch) {
    if (!managedKeys.includes(key)) {
      throw new Error("Unknown managed TOML field");
    }
    const node = fields.get(key);
    if (node) {
      if (value === undefined) {
        remove(...node.range);
      } else {
        edits.push({ start: node.value.range[0], end: node.value.range[1], value });
      }
    } else if (value !== undefined) {
      (topKeys.includes(key) ? top : local).push(`${key} = ${value}`);
    }
  }
  if (top.length) {
    const prefix = topEnd && source[topEnd - 1] !== "\n" ? eol : "";
    edits.push({ start: topEnd, end: topEnd, value: prefix + top.join(eol) + eol });
  }
  if (local.length) {
    if (provider) {
      const newline = source.indexOf("\n", provider.key.range[1]);
      const at = newline < 0 ? source.length : newline + 1;
      edits.push({ start: at, end: at, value: (newline < 0 ? eol : "") + local.join(eol) + eol });
    } else {
      // Append after the top-level inserts, including when the original file was empty.
      source += `${eol}[${PROVIDER_TABLE}]${eol}${local.join(eol)}${eol}`;
    }
  }
  if (
    removeEmptyProvider &&
    provider &&
    provider.body.length > 0 &&
    provider.body.every(n =>
      [...fields].some(
        ([key, node]) => node === n && patch.has(key) && patch.get(key) === undefined
      )
    )
  ) {
    const end = source.indexOf("]", provider.key.range[1]) + 1;
    remove(provider.range[0], end);
  }
  for (const { start, end, value } of edits.sort((a, b) => b.start - a.start || b.end - a.end)) {
    source = source.slice(0, start) + value + source.slice(end);
  }
  inspectToml(source);
  return source;
}
