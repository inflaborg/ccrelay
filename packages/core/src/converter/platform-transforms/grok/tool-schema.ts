/**
 * Grok tool parameter schemas.
 *
 * xAI Chat Completions accepts a root `oneOf`/`anyOf` only when every branch is an
 * inline object. Azure-hosted Grok accepts that shape but ignores the union, so
 * tool calls arrive with empty arguments. Two strategies share one expander:
 * `inline-union` for xAI, `merge` for Azure Grok.
 */

import { isPlainObject } from "../passthrough";

export type GrokSchemaStrategy = "inline-union" | "merge";

export interface GrokSchemaNormalizeResult {
  parameters: Record<string, unknown>;
  warning?: string;
}

const MAX_EXPAND_DEPTH = 16;
const VARIANT_HINT_MARK = "Required fields by variant:";

const EMPTY_OBJECT_SCHEMA: Record<string, unknown> = { type: "object", properties: {} };
const PERMISSIVE_OBJECT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
};

class SchemaNormalizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SchemaNormalizeError";
  }
}

function cloneJson<T>(value: T): T {
  return structuredClone(value);
}

function decodePointerToken(token: string): string {
  let decoded = token;
  try {
    decoded = decodeURIComponent(token);
  } catch {
    decoded = token;
  }
  return decoded.replace(/~1/g, "/").replace(/~0/g, "~");
}

function resolveJsonPointer(root: unknown, ref: string): unknown {
  if (ref === "#") {
    return root;
  }
  if (!ref.startsWith("#/")) {
    return undefined;
  }
  let current: unknown = root;
  for (const raw of ref.slice(2).split("/")) {
    const key = decodePointerToken(raw);
    if (Array.isArray(current)) {
      if (!/^(0|[1-9]\d*)$/.test(key)) {
        return undefined;
      }
      const index = Number(key);
      if (index >= current.length) {
        return undefined;
      }
      current = current[index];
      continue;
    }
    if (!isPlainObject(current) || !(key in current)) {
      return undefined;
    }
    current = current[key];
  }
  return current;
}

function refPointsIntoUnion(ref: string): boolean {
  return /(?:^|\/)(?:oneOf|anyOf|allOf)(?:\/|$)/.test(ref);
}

/**
 * Follow local `$ref` links. Sibling keys override the target. Cycles and
 * pointers into a union (`#/oneOf/...`) are rejected.
 */
function derefSchema(
  root: Record<string, unknown>,
  schema: unknown,
  seen: Set<string>
): Record<string, unknown> {
  let current = schema;
  const localSeen = new Set(seen);
  while (isPlainObject(current) && typeof current.$ref === "string") {
    const ref = current.$ref;
    if (!ref.startsWith("#")) {
      throw new SchemaNormalizeError(`external $ref ${ref}`);
    }
    if (refPointsIntoUnion(ref)) {
      throw new SchemaNormalizeError(`$ref into union ${ref}`);
    }
    if (localSeen.has(ref)) {
      throw new SchemaNormalizeError(`cyclic $ref ${ref}`);
    }
    localSeen.add(ref);
    const target = resolveJsonPointer(root, ref);
    if (!isPlainObject(target)) {
      throw new SchemaNormalizeError(`unresolved $ref ${ref}`);
    }
    const siblings = { ...current };
    delete siblings.$ref;
    current = { ...target, ...siblings };
  }
  if (!isPlainObject(current)) {
    throw new SchemaNormalizeError("schema is not an object");
  }
  return current;
}

function schemaAllowsObject(schema: Record<string, unknown>): boolean {
  const typ = schema.type;
  if (typ === undefined) {
    return true;
  }
  if (typ === "object") {
    return true;
  }
  return Array.isArray(typ) && typ.includes("object");
}

function unionKeyOf(schema: Record<string, unknown>): "oneOf" | "anyOf" | undefined {
  if (Array.isArray(schema.oneOf)) {
    return "oneOf";
  }
  if (Array.isArray(schema.anyOf)) {
    return "anyOf";
  }
  return undefined;
}

function mergeRequired(a: unknown, b: unknown): string[] | undefined {
  const left = Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
  const right = Array.isArray(b) ? b.filter((x): x is string => typeof x === "string") : [];
  if (left.length === 0 && right.length === 0) {
    return undefined;
  }
  return [...new Set([...left, ...right])];
}

function overlayParent(
  parent: Record<string, unknown>,
  child: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...parent, ...child, type: "object" };
  const parentProps = isPlainObject(parent.properties) ? parent.properties : undefined;
  const childProps = isPlainObject(child.properties) ? child.properties : undefined;
  if (parentProps || childProps) {
    out.properties = { ...(parentProps ?? {}), ...(childProps ?? {}) };
  }
  const required = mergeRequired(parent.required, child.required);
  if (required) {
    out.required = required;
  } else {
    delete out.required;
  }
  delete out.oneOf;
  delete out.anyOf;
  return out;
}

/**
 * Expand one union branch into zero or more inline object schemas.
 * Non-object branches (`null`, scalars) are dropped.
 */
function expandBranch(
  root: Record<string, unknown>,
  branch: unknown,
  depth: number,
  seen: Set<string>
): Record<string, unknown>[] {
  if (depth > MAX_EXPAND_DEPTH) {
    throw new SchemaNormalizeError("union expansion exceeded depth limit");
  }
  const resolved = derefSchema(root, branch, seen);
  if (!schemaAllowsObject(resolved)) {
    return [];
  }
  const key = unionKeyOf(resolved);
  if (!key) {
    return [{ ...resolved, type: "object" }];
  }
  const kids = resolved[key] as unknown[];
  const parent = { ...resolved };
  delete parent.oneOf;
  delete parent.anyOf;
  const out: Record<string, unknown>[] = [];
  for (const kid of kids) {
    for (const expanded of expandBranch(root, kid, depth + 1, seen)) {
      out.push(overlayParent(parent, expanded));
    }
  }
  return out;
}

function copyRootDefs(source: Record<string, unknown>, target: Record<string, unknown>): void {
  if (source.$defs !== undefined && target.$defs === undefined) {
    target.$defs = source.$defs;
  }
  if (source.definitions !== undefined && target.definitions === undefined) {
    target.definitions = source.definitions;
  }
}

function normalizeRootType(schema: Record<string, unknown>): void {
  if (Array.isArray(schema.type) && schema.type.includes("object")) {
    schema.type = "object";
  }
}

function isInlineObjectBranch(branch: unknown): boolean {
  if (!isPlainObject(branch)) {
    return false;
  }
  if (typeof branch.$ref === "string") {
    return false;
  }
  if (branch.type !== "object") {
    return false;
  }
  if (branch.oneOf !== undefined || branch.anyOf !== undefined) {
    return false;
  }
  return true;
}

/** True when xAI Chat Completions already accepts this root schema. */
export function isXaiCompliantToolSchema(parameters: unknown): boolean {
  if (!isPlainObject(parameters)) {
    return false;
  }
  if (typeof parameters.$ref === "string") {
    return false;
  }
  if (Array.isArray(parameters.type)) {
    return false;
  }
  if (parameters.type !== undefined && parameters.type !== "object") {
    return false;
  }
  for (const key of ["oneOf", "anyOf"] as const) {
    const branches = parameters[key];
    if (branches === undefined) {
      continue;
    }
    if (!Array.isArray(branches) || branches.length === 0) {
      return false;
    }
    if (!branches.every(isInlineObjectBranch)) {
      return false;
    }
  }
  return true;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function schemasEqual(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

function enumValuesOf(root: Record<string, unknown>, schema: unknown): unknown[] | undefined {
  try {
    const resolved = derefSchema(root, schema, new Set());
    if (resolved.const !== undefined) {
      return [resolved.const];
    }
    if (Array.isArray(resolved.enum)) {
      return resolved.enum as unknown[];
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function mergePropertySchemas(root: Record<string, unknown>, schemas: unknown[]): unknown {
  if (schemas.length === 1) {
    return schemas[0];
  }
  if (schemas.every(s => schemasEqual(s, schemas[0]))) {
    return schemas[0];
  }
  const enums = schemas.map(s => enumValuesOf(root, s));
  if (enums.every((e): e is unknown[] => Array.isArray(e))) {
    const merged: unknown[] = [];
    for (const list of enums) {
      for (const value of list) {
        if (!merged.some(existing => schemasEqual(existing, value))) {
          merged.push(value);
        }
      }
    }
    const first = schemas[0];
    const base = isPlainObject(first) ? { ...first } : {};
    delete base.const;
    delete base.$ref;
    return { ...base, enum: merged };
  }
  const unique: unknown[] = [];
  for (const schema of schemas) {
    if (!unique.some(existing => schemasEqual(existing, schema))) {
      unique.push(schema);
    }
  }
  return unique.length === 1 ? unique[0] : { anyOf: unique };
}

function requiredNames(schema: Record<string, unknown>): string[] {
  if (!Array.isArray(schema.required)) {
    return [];
  }
  return schema.required.filter((x): x is string => typeof x === "string");
}

function intersectRequired(branches: Record<string, unknown>[]): string[] {
  if (branches.length === 0) {
    return [];
  }
  return requiredNames(branches[0]).filter(name =>
    branches.every(branch => requiredNames(branch).includes(name))
  );
}

function unionRequired(branches: Record<string, unknown>[]): string[] {
  const out: string[] = [];
  for (const branch of branches) {
    for (const name of requiredNames(branch)) {
      if (!out.includes(name)) {
        out.push(name);
      }
    }
  }
  return out;
}

function branchLabel(root: Record<string, unknown>, branch: Record<string, unknown>): string {
  const props = isPlainObject(branch.properties) ? branch.properties : {};
  for (const [name, schema] of Object.entries(props)) {
    const values = enumValuesOf(root, schema);
    if (values && values.length === 1) {
      return `${name}=${JSON.stringify(values[0])}`;
    }
  }
  return "";
}

function variantHint(root: Record<string, unknown>, branches: Record<string, unknown>[]): string {
  const parts = branches.map((branch, index) => {
    const label = branchLabel(root, branch) || `variant ${index + 1}`;
    const required = requiredNames(branch);
    return required.length > 0 ? `${label}: requires ${required.join(", ")}` : label;
  });
  return `${VARIANT_HINT_MARK} ${parts.join("; ")}`;
}

function appendDescription(schema: Record<string, unknown>, hint: string): void {
  const current = typeof schema.description === "string" ? schema.description : "";
  if (current.includes(VARIANT_HINT_MARK)) {
    return;
  }
  schema.description = current.length > 0 ? `${current}\n${hint}` : hint;
}

function collectMergeBranches(
  root: Record<string, unknown>,
  schema: Record<string, unknown>
): { branches: Record<string, unknown>[]; mode: "union" | "allOf" } | undefined {
  const union = unionKeyOf(schema);
  if (union) {
    const branches = (schema[union] as unknown[]).flatMap(branch =>
      expandBranch(root, branch, 0, new Set())
    );
    return { branches, mode: "union" };
  }
  if (Array.isArray(schema.allOf)) {
    const branches = schema.allOf.flatMap(branch => expandBranch(root, branch, 0, new Set()));
    return { branches, mode: "allOf" };
  }
  return undefined;
}

function mergeBranches(
  root: Record<string, unknown>,
  schema: Record<string, unknown>,
  branches: Record<string, unknown>[],
  mode: "union" | "allOf"
): Record<string, unknown> {
  const properties: Record<string, unknown[]> = {};
  // Root properties apply to every variant. Collect them first so a branch that only
  // lists `required` does not drop fields the tool still accepts.
  const rootProps = isPlainObject(schema.properties) ? schema.properties : {};
  for (const [name, value] of Object.entries(rootProps)) {
    properties[name] = [value];
  }
  for (const branch of branches) {
    const props = isPlainObject(branch.properties) ? branch.properties : {};
    for (const [name, value] of Object.entries(props)) {
      properties[name] ??= [];
      properties[name].push(value);
    }
  }
  const mergedProps: Record<string, unknown> = {};
  for (const [name, values] of Object.entries(properties)) {
    mergedProps[name] = mergePropertySchemas(root, values);
  }

  const rootRequired = requiredNames(schema);
  const branchRequired = mode === "allOf" ? unionRequired(branches) : intersectRequired(branches);
  const required = [...new Set([...rootRequired, ...branchRequired])];

  const out: Record<string, unknown> = { ...schema, type: "object", properties: mergedProps };
  delete out.oneOf;
  delete out.anyOf;
  delete out.allOf;
  if (required.length > 0) {
    out.required = required;
  } else {
    delete out.required;
  }
  if (branches.length > 0 && branches.every(b => b.additionalProperties === false)) {
    out.additionalProperties = false;
  }
  if (mode === "union" && branches.length > 1) {
    appendDescription(out, variantHint(root, branches));
  }
  copyRootDefs(root, out);
  return out;
}

function prepareRoot(parameters: unknown): Record<string, unknown> {
  if (!isPlainObject(parameters)) {
    return cloneJson(EMPTY_OBJECT_SCHEMA);
  }
  const root = cloneJson(parameters);
  const resolved = derefSchema(root, root, new Set());
  const next = { ...resolved };
  copyRootDefs(root, next);
  normalizeRootType(next);
  if (next.type === undefined) {
    next.type = "object";
  }
  if (next.type !== "object") {
    throw new SchemaNormalizeError("root type is not object");
  }
  return next;
}

function applyInlineUnion(root: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...root, type: "object" };
  for (const key of ["oneOf", "anyOf"] as const) {
    if (!Array.isArray(out[key])) {
      continue;
    }
    const branches = (out[key] as unknown[]).flatMap(branch =>
      expandBranch(root, branch, 0, new Set())
    );
    if (branches.length === 0) {
      delete out[key];
    } else {
      out[key] = branches;
    }
  }
  copyRootDefs(root, out);
  return out;
}

/**
 * Normalize one function tool's `parameters` for a Grok upstream.
 * Does not mutate `parameters`. Idempotent. Compliant xAI schemas are returned as-is
 * for `inline-union`.
 */
export function normalizeGrokToolParameters(
  parameters: unknown,
  strategy: GrokSchemaStrategy
): GrokSchemaNormalizeResult {
  try {
    if (strategy === "inline-union" && isXaiCompliantToolSchema(parameters)) {
      return { parameters: parameters as Record<string, unknown> };
    }
    if (
      strategy === "merge" &&
      isPlainObject(parameters) &&
      parameters.oneOf === undefined &&
      parameters.anyOf === undefined &&
      parameters.allOf === undefined &&
      typeof parameters.$ref !== "string" &&
      !Array.isArray(parameters.type) &&
      (parameters.type === undefined || parameters.type === "object")
    ) {
      return { parameters };
    }

    const root = prepareRoot(parameters);
    if (strategy === "inline-union") {
      return { parameters: applyInlineUnion(root) };
    }

    const collected = collectMergeBranches(root, root);
    if (!collected) {
      return { parameters: root };
    }
    if (collected.branches.length === 0) {
      throw new SchemaNormalizeError("union has no object branches");
    }
    return {
      parameters: mergeBranches(root, root, collected.branches, collected.mode),
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : "schema normalize failed";
    return {
      parameters: cloneJson(PERMISSIVE_OBJECT_SCHEMA),
      warning: reason,
    };
  }
}
