import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

export function readOptional(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/** Same-directory rename; fail rather than replacing a concurrently edited file. */
export function atomicWrite(file: string, content: string, expected?: string | null): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = path.join(dir, `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temp, content, { mode: 0o600, flag: "wx" });
    if (expected !== undefined && readOptional(file) !== expected) {
      throw new Error(`File changed during update: ${path.basename(file)}. Reload and retry.`);
    }
    // Keep user-managed symlinks intact.
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) {
      atomicWrite(fs.realpathSync(file), content, expected);
    } else {
      fs.renameSync(temp, file);
    }
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
