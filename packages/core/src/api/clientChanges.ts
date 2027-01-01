import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { z } from "zod";
import { modify, applyEdits, parseTree, findNodeAtLocation } from "jsonc-parser";
import { atomicWrite, readOptional } from "../config/atomicFile";
import { CCRELAY_MODEL_ALIAS_HEADER } from "../converter/models-fallback";
import { editToml, inspectToml, managedKeys } from "./codexToml";

export type ClientTarget = "claudeCode" | "codex" | "claudeDesktop";
type Obj = Record<string, unknown>;
const changeSchema = z.object({
  keys: z.array(z.string()).min(1),
  before: z.unknown().optional(),
  after: z.unknown().optional(),
});
const journalSchema = z.object({
  version: z.literal(1),
  entryId: z.string().uuid().optional(),
  createdEntry: z.boolean().optional(),
  files: z.array(
    z.object({
      name: z.string(),
      original: z.string().nullable(),
      changes: z.array(changeSchema),
      createdProvider: z.boolean().optional(),
      createdEnv: z.boolean().optional(),
    })
  ),
});
type Journal = z.infer<typeof journalSchema>;
type Change = z.infer<typeof changeSchema>;
/** Enforce the same ownership boundaries before apply and restore. In particular,
 * a malformed record must never be able to replace an entire env object or profile list. */
function assertManaged(target: ClientTarget, name: string, changes: Change[]): void {
  const allowed = (keys: string[]) => {
    const [field, child] = keys;
    if (target === "codex") {
      return name === "config.toml" && keys.length === 1 && managedKeys.includes(field);
    }
    if (target === "claudeCode") {
      return (
        name === "settings.json" &&
        keys.length === 2 &&
        field === "env" &&
        ([
          "ANTHROPIC_BASE_URL",
          "ANTHROPIC_AUTH_TOKEN",
          "API_TIMEOUT_MS",
          "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
        ].includes(child) ||
          /^ANTHROPIC_DEFAULT_(FABLE|OPUS|SONNET|HAIKU)_MODEL(_DESCRIPTION|_SUPPORTED_CAPABILITIES)?$/.test(
            child
          ))
      );
    }
    if (name === "developer_settings.json") {
      return keys.length === 1 && field === "allowDevTools";
    }
    if (name === "claude_desktop_config.json") {
      return keys.length === 1 && field === "deploymentMode";
    }
    if (name === "configLibrary/_meta.json") {
      return keys.length === 1 && field === "appliedId";
    }
    if (!/^configLibrary\/[\w-]+\.json$/.test(name)) {
      return false;
    }
    if (field === "inferenceCustomHeaders") {
      return keys.length === 2 && child === CCRELAY_MODEL_ALIAS_HEADER;
    }
    return (
      keys.length === 1 &&
      [
        "coworkEgressAllowedHosts",
        "disableDeploymentModeChooser",
        "inferenceProvider",
        "inferenceGatewayBaseUrl",
        "inferenceGatewayApiKey",
        "disableEssentialTelemetry",
        "disableNonessentialTelemetry",
      ].includes(field)
    );
  };
  if (
    !changes.every(c => allowed(c.keys)) ||
    (!changes.length && (target !== "claudeDesktop" || name !== "configLibrary/_meta.json"))
  ) {
    throw new Error("Unrecognized client configuration change. No files were modified.");
  }
}
const journalPath = (target: ClientTarget) =>
  path.join(os.homedir(), ".ccrelay", "backups", "clients", target, "active.json");
export function hasClientChanges(target: ClientTarget): boolean {
  return fs.existsSync(journalPath(target));
}
function readJournal(target: ClientTarget): Journal {
  const raw = readOptional(journalPath(target));
  if (raw === null) {
    return { version: 1, files: [] };
  }
  try {
    return journalSchema.parse(JSON.parse(raw));
  } catch {
    throw new Error("Invalid client change record. No files were modified.");
  }
}
export type ClientBackupState = "missing" | "original" | "relay" | "invalid";
export function clientBackupState(
  target: ClientTarget,
  root: string,
  wasRelay: (read: (name: string) => string | null) => boolean
): ClientBackupState {
  try {
    const journal = readJournal(target);
    if (!journal.files.length) {
      return "missing";
    }
    for (const file of journal.files) {
      assertManaged(target, file.name, file.changes);
    }
    // An earlier release may already have connected this client before tracking started.
    // Unchanged Desktop files (e.g. a previous profile) aren't in the change record.
    const connected = wasRelay(name => {
      const file = journal.files.find(f => f.name === name);
      return file ? file.original : readOptional(path.join(root, name));
    });
    return connected ? "relay" : "original";
  } catch {
    return "invalid";
  }
}

/** Never expose previous or applied values (including tokens) to the UI. */
export function trackedFields(target: ClientTarget): string[] {
  try {
    const journal = readJournal(target);
    const fields = journal.files.flatMap(file =>
      file.changes.map(({ keys }) => {
        const table =
          target === "codex" && ["name", "base_url", "experimental_bearer_token"].includes(keys[0])
            ? "model_providers.ccrelay."
            : "";
        return `${file.name} · ${table}${keys.join(".")}`;
      })
    );
    if (journal.createdEntry) {
      fields.push("configLibrary/_meta.json · entries[CCRelay]");
    }
    return fields;
  } catch {
    return [];
  }
}

function object(value: unknown): value is Obj {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function parseClientJson(raw: string | null): Obj {
  if (raw === null) {
    return {};
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Invalid client JSON. Fix the file before retrying.");
  }
  if (!object(data)) {
    throw new Error("Invalid client settings: expected a JSON object");
  }
  return data;
}
/** Apply leaf edits directly to the current source. Do not round unrelated large
 * integers, replace a user-owned array or reformat the rest of the document. */
function jsonEdit(raw: string, keys: (string | number)[], value: unknown): string {
  const options = {
    formattingOptions: {
      insertSpaces: true,
      tabSize: 2,
      eol: raw.includes("\r\n") ? "\r\n" : "\n",
    },
  };
  return applyEdits(raw, modify(raw, keys, value, options));
}

/** Remove exactly one row and one separator. Preserve all other entries verbatim. */
function withoutEntry(raw: string, index: number): string {
  const tree = parseTree(raw);
  const nodes = tree && findNodeAtLocation(tree, ["entries"])?.children;
  if (!nodes?.[index]) {
    throw new Error("Invalid profile list");
  }
  const row = nodes[index],
    prev = nodes[index - 1],
    next = nodes[index + 1];
  const start = prev ? prev.offset + prev.length : row.offset;
  const end = !prev && next ? next.offset : row.offset + row.length;
  return raw.slice(0, start) + raw.slice(end);
}

function diff(before: Obj, after: Obj, keys: string[] = [], changes: Change[] = []): Change[] {
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = Object.prototype.hasOwnProperty.call(before, key) ? before[key] : undefined;
    const b = Object.prototype.hasOwnProperty.call(after, key) ? after[key] : undefined;
    if (equal(a, b)) {
      continue;
    }
    if ((a === undefined || object(a)) && object(b)) {
      diff(a ?? {}, b, [...keys, key], changes);
    } else {
      changes.push({ keys: [...keys, key], before: a, after: b });
    }
  }
  return changes;
}
function tomlFields(raw: string) {
  const { fields, provider } = inspectToml(raw);
  return {
    values: Object.fromEntries([...fields].map(([key, n]) => [key, raw.slice(...n.value.range)])),
    provider: !!provider,
  };
}

/** Keep the original snapshot for inspection. Restore ONLY the tracked leaf edits.
 * Repeated writes keep the first before-value unless the user edited that leaf in between. */
export function saveClientFiles(
  target: ClientTarget,
  root: string,
  updates: Record<string, string>,
  entryId?: string,
  snapshots?: Map<string, string | null>
) {
  const journal = readJournal(target);
  if (entryId) {
    journal.entryId = entryId;
  }
  const writes = [];
  for (const [name, desired] of Object.entries(updates)) {
    let content = desired;
    const file = path.join(root, name);
    const original = readOptional(file);
    if (snapshots?.has(file) && original !== snapshots.get(file)) {
      throw new Error("Client configuration changed. Reload and retry.");
    }
    const record: Journal["files"][number] = journal.files.find(r => r.name === name) ?? {
      name,
      original,
      changes: [],
    };
    let changes: Change[];
    if (target === "codex") {
      const from = tomlFields(original ?? ""),
        to = tomlFields(content);
      if (!from.provider && to.provider) {
        record.createdProvider = true;
      }
      changes = diff(from.values, to.values);
    } else {
      const from = parseClientJson(original),
        to = parseClientJson(content);
      if (target === "claudeCode" && from.env === undefined && object(to.env)) {
        record.createdEnv = true;
      }
      content = original ?? "{}\n";
      if (name === "configLibrary/_meta.json" && entryId) {
        if (!equal(from.entries, to.entries)) {
          journal.createdEntry = true;
          const entry = { id: entryId, name: "CCRelay" };
          content = Array.isArray(from.entries)
            ? jsonEdit(content, ["entries", -1], entry)
            : jsonEdit(content, ["entries"], [entry]);
        }
        delete from.entries;
        delete to.entries;
      }
      changes = diff(from, to);
      for (const change of changes) {
        content = jsonEdit(content, change.keys, change.after);
      }
      if (!equal(parseClientJson(content), parseClientJson(desired))) {
        throw new Error("Client settings cannot be edited safely");
      }
    }
    if (!changes.length && (target === "codex" || content === original || original === null)) {
      continue;
    }
    assertManaged(target, name, changes);
    for (const change of changes) {
      const old = record.changes.find(c => equal(c.keys, change.keys));
      if (old) {
        if (!equal(change.before, old.after)) {
          old.before = change.before;
        }
        old.after = change.after;
      } else {
        record.changes.push(change);
      }
    }
    if (!journal.files.includes(record)) {
      journal.files.push(record);
    }
    writes.push({ file, content, original });
  }
  if (!writes.length) {
    return;
  }
  // Write ahead. A partial write can be retried: restore compares against the actual live values.
  atomicWrite(journalPath(target), JSON.stringify(journal, null, 2));
  for (const { file, content, original } of writes) {
    atomicWrite(file, content, original);
  }
}

export function desktopEntryId(): string {
  return readJournal("claudeDesktop").entryId ?? randomUUID();
}
export function saveClientFile(
  target: ClientTarget,
  file: string,
  content: string,
  expected: string | null
) {
  const root = target === "claudeDesktop" ? path.dirname(path.dirname(file)) : path.dirname(file);
  saveClientFiles(
    target,
    root,
    { [path.relative(root, file).split(path.sep).join("/")]: content },
    undefined,
    new Map([[file, expected]])
  );
}
export interface OfficialPlan {
  name: string;
  raw: string;
  changes: Change[];
}

/** Switching to first-party defaults is an explicit operation, not a backup restore.
 * A safety copy of today's relay settings must never become the pre-connection baseline. */
export function applyOfficialPlan(
  target: ClientTarget,
  root: string,
  plan: OfficialPlan,
  backup: ClientBackupState
) {
  const { name, raw, changes } = plan;
  assertManaged(target, name, changes);
  let content = raw;
  if (target === "codex") {
    content = editToml(raw, new Map(changes.map(c => [c.keys[0], undefined])));
  } else {
    const expected = parseClientJson(raw);
    for (const { keys, before, after } of changes) {
      if (patchJsonIfUnchanged(expected, keys, before, after) !== true) {
        throw new Error("Client configuration changed. Reload and retry.");
      }
      content = jsonEdit(content, keys, after);
    }
    if (!equal(parseClientJson(content), expected)) {
      throw new Error("Client settings cannot be edited safely");
    }
  }
  const active = journalPath(target);
  const dir = path.dirname(active);
  const id = `${Date.now()}-${randomUUID()}`;
  atomicWrite(
    path.join(dir, `before-official-${id}.json`),
    JSON.stringify({ name, original: raw }, null, 2),
    null
  );
  // Extend only a genuine baseline. This also records previously untouched
  // model overrides removed by this explicit switch, for a later field restore.
  if (backup === "original") {
    saveClientFiles(
      target,
      root,
      { [name]: content },
      undefined,
      new Map([[path.join(root, name), raw]])
    );
    return;
  }
  atomicWrite(path.join(root, name), content, raw);
  if (backup === "relay") {
    fs.renameSync(active, path.join(dir, `relay-${id}.json`));
  }
}

function patchJsonIfUnchanged(
  root: Obj,
  keys: string[],
  expected: unknown,
  replacement: unknown
): boolean | undefined {
  let parent = root;
  for (const key of keys.slice(0, -1)) {
    const next = parent[key];
    if (!Object.prototype.hasOwnProperty.call(parent, key) || !object(next)) {
      return false;
    }
    parent = next;
  }
  const key = keys[keys.length - 1];
  const current = Object.prototype.hasOwnProperty.call(parent, key) ? parent[key] : undefined;
  if (equal(current, replacement)) {
    return undefined;
  }
  if (!equal(current, expected)) {
    return false;
  }
  if (replacement === undefined) {
    delete parent[key];
  } else {
    Object.defineProperty(parent, key, {
      value: replacement,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return true;
}
export function restoreClientChanges(target: ClientTarget, root: string) {
  const journal = readJournal(target);
  if (!journal.files.length) {
    throw new Error("No tracked changes; existing settings were left untouched.");
  }
  let skipped = 0;
  const writes = [];
  const entryName = `configLibrary/${journal.entryId}.json`;
  // Plan the profile first: if it has user settings left, keep it discoverable in Desktop.
  const records = journal.files
    .slice()
    .sort((a, b) => Number(b.name === entryName) - Number(a.name === entryName));
  let keepEntry = false;
  let removedEntry = false;
  for (const record of records) {
    assertManaged(target, record.name, record.changes);
    const file = path.join(root, record.name);
    const raw = readOptional(file);
    if (raw === null) {
      skipped += record.changes.length;
      continue;
    }
    let content: string;
    if (target === "codex") {
      const { values } = tomlFields(raw);
      const patch = new Map<string, string | undefined>();
      for (const change of record.changes) {
        const key = change.keys[0];
        if (values[key] === change.after) {
          patch.set(key, z.string().optional().parse(change.before));
        } else if (values[key] !== change.before) {
          skipped++;
        }
      }
      content = editToml(raw, patch, record.createdProvider && patch.size > 0);
    } else {
      const data = parseClientJson(raw);
      content = raw;
      const touched = new Set<string>();
      for (const change of record.changes) {
        const applied = patchJsonIfUnchanged(data, change.keys, change.after, change.before);
        if (!applied) {
          if (applied === false) {
            skipped++;
          }
          continue;
        }
        touched.add(change.keys[0]);
        content = jsonEdit(content, change.keys, change.before);
      }
      if (
        record.name === entryName &&
        record.original === null &&
        touched.has("inferenceCustomHeaders") &&
        object(data.inferenceCustomHeaders) &&
        !Object.keys(data.inferenceCustomHeaders).length
      ) {
        delete data.inferenceCustomHeaders;
        content = jsonEdit(content, ["inferenceCustomHeaders"], undefined);
      }
      if (
        record.createdEnv &&
        touched.has("env") &&
        object(data.env) &&
        !Object.keys(data.env).length
      ) {
        delete data.env;
        content = jsonEdit(content, ["env"], undefined);
      }
      if (record.name === entryName) {
        keepEntry = record.original !== null || Object.keys(data).length > 0;
      }
      if (
        journal.createdEntry &&
        journal.entryId &&
        record.name === "configLibrary/_meta.json" &&
        Array.isArray(data.entries)
      ) {
        const index = data.entries.findIndex(e =>
          equal(e, { id: journal.entryId, name: "CCRelay" })
        );
        if (index >= 0 && !keepEntry) {
          const onlyAdded =
            data.entries.length === 1 &&
            !Object.prototype.hasOwnProperty.call(parseClientJson(record.original), "entries");
          content = onlyAdded
            ? jsonEdit(content, ["entries"], undefined)
            : withoutEntry(content, index);
          removedEntry = true;
          if (onlyAdded) {
            delete data.entries;
          } else {
            data.entries.splice(index, 1);
          }
        } else {
          skipped++;
        }
      }
      if (!equal(parseClientJson(content), data)) {
        throw new Error("Client settings cannot be restored safely");
      }
    }
    if (content !== raw) {
      writes.push({
        file,
        raw,
        content,
        remove:
          record.name === entryName &&
          record.original === null &&
          Object.keys(parseClientJson(content)).length === 0,
      });
    }
  }
  writes.sort((a, b) => Number(a.remove) - Number(b.remove));
  for (const { file, raw, content, remove } of writes) {
    if (removedEntry && remove && readOptional(file) === raw) {
      fs.unlinkSync(file);
    } else {
      atomicWrite(file, content, raw);
    }
  }
  const active = journalPath(target);
  fs.renameSync(active, path.join(path.dirname(active), `${Date.now()}-${randomUUID()}.json`));
  return skipped;
}
