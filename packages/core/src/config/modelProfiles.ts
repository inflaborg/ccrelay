import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { z } from "zod";
import {
  defaultModelCapabilities,
  codexBudget,
  modelKey,
  type ModelIdentity,
  type ModelProfile,
} from "../converter/model-meta/profiles";

const id = z.string().trim().min(1).max(1024);
const tokens = z.number().int().positive().max(1_000_000_000);
const toolScope = z.union([z.boolean(), z.enum(["auto", "responses", "chat", "unknown"])]);
const capabilities = z.strictObject({
  contextWindow: tokens.min(100),
  maxInputTokens: tokens.min(100).nullable(),
  image: z.boolean(),
  reasoning: z.boolean(),
  tools: toolScope,
  parallelTools: toolScope,
});
const overrides = capabilities.partial().extend({
  tools: z.boolean().optional(),
  parallelTools: z.boolean().optional(),
  toolSearch: z.boolean().optional(),
  autoCompactTokenLimit: tokens.optional(),
});
const globalCapabilities = capabilities.refine(
  c =>
    c.maxInputTokens === null ||
    (c.maxInputTokens <= c.contextWindow && c.maxInputTokens * 100 >= c.contextWindow),
  "Invalid input limit"
);
const identity = { providerId: id, modelId: id };
export const profileUpdate = z.discriminatedUnion("scope", [
  z.strictObject({ ...identity, scope: z.literal("global"), values: globalCapabilities }),
  z.strictObject({ ...identity, scope: z.literal("codex"), values: overrides }),
]);
const fileSchema = z.strictObject({
  version: z.literal(2),
  profiles: z.array(
    z
      .strictObject({ ...identity, global: globalCapabilities, codex: overrides })
      .refine(
        row => codexBudget({ ...row.global, ...row.codex }).percent > 0,
        "Invalid Codex input limit"
      )
  ),
});

// v1 initialized every global parallel flag to false, including GPT-6. Keep
// explicitly enabled flags and all per-client decisions during the upgrade.
const legacy = z.strictObject({
  version: z.literal(1),
  profiles: z.array(
    z.strictObject({
      ...identity,
      global: capabilities.omit({ tools: true }).extend({ parallelTools: z.boolean() }),
      codex: overrides,
    })
  ),
});
function parseProfiles(data: { version?: number }) {
  if (data?.version !== 1) {
    return fileSchema.parse(data);
  }
  const old = legacy.parse(data);
  return fileSchema.parse({
    version: 2,
    profiles: old.profiles.map(row => ({
      ...row,
      global: { ...row.global, tools: "auto", parallelTools: row.global.parallelTools || "auto" },
    })),
  });
}

// Only the leader serves proxy traffic. Update the read-only snapshot on load/save,
// rather than reading and validating a possibly large JSON file for every request.
let currentProfiles: ReadonlyMap<string, ModelProfile> = new Map();
export function activeModelProfile(identity: ModelIdentity) {
  return currentProfiles.get(modelKey(identity));
}

export function modelProfilesPath(): string {
  return path.join(os.homedir(), ".ccrelay", "model-meta.json");
}

/** Synchronous read-modify-rename: never replace an unreadable file with defaults. */
export function loadModelProfiles(
  models: ModelIdentity[],
  file = modelProfilesPath(),
  update?: z.infer<typeof profileUpdate>
): Map<string, ModelProfile> {
  const profiles = new Map<string, ModelProfile>();
  let changed = !fs.existsSync(file);
  if (!changed) {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { version?: number };
    const saved = parseProfiles(raw);
    changed = raw.version === 1;
    for (const row of saved.profiles) {
      const key = modelKey(row);
      if (profiles.has(key)) {
        throw new Error("Duplicate model in model-meta.json");
      }
      profiles.set(key, row);
    }
  }
  for (const { providerId, modelId } of update ? [...models, update] : models) {
    const key = modelKey({ providerId, modelId });
    if (!profiles.has(key)) {
      profiles.set(key, {
        providerId,
        modelId,
        global: defaultModelCapabilities(modelId),
        codex: {},
      });
      changed = true;
    }
  }
  if (update) {
    const row = profiles.get(modelKey(update))!;
    if (update.scope === "global") {
      row.global = update.values;
    } else {
      row.codex = update.values;
    }
    changed = true;
  }
  if (changed) {
    const data = fileSchema.parse({ version: 2, profiles: [...profiles.values()] });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeJsonAtomically(file, data);
  }
  if (file === modelProfilesPath()) {
    currentProfiles = profiles;
  }
  return profiles;
}

export function writeJsonAtomically(file: string, data: unknown): void {
  const content = `${JSON.stringify(data, null, 2)}\n`;
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === content) {
    return;
  }
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, content, { mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** Move both global and client overrides. Refuse to silently overwrite a previous identity. */
export function moveProviderProfiles(from: string, to: string): (() => void) | undefined {
  const file = modelProfilesPath();
  if (!fs.existsSync(file)) {
    return;
  }
  const previous = loadModelProfiles([]);
  const rows = [...previous.values()];
  if (!rows.some(row => row.providerId === from)) {
    return;
  }
  const moved = rows.map(row => {
    if (row.providerId !== from) {
      return row;
    }
    const next = { ...row, providerId: to };
    if (previous.has(modelKey(next))) {
      throw new Error("Destination already has model settings");
    }
    return next;
  });
  writeJsonAtomically(file, { version: 2, profiles: moved });
  currentProfiles = new Map(moved.map(row => [modelKey(row), row]));
  return () => {
    writeJsonAtomically(file, { version: 2, profiles: rows });
    currentProfiles = previous;
  };
}
