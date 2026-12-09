import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCRIPT = path.join(ROOT, "scripts/check-changelog-release.mjs");

describe("check-changelog-release", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function writeChangelog(body: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-changelog-"));
    dirs.push(dir);
    const file = path.join(dir, "CHANGELOG.md");
    fs.writeFileSync(file, body, "utf8");
    return file;
  }

  function run(
    changelog: string,
    version: string
  ): { status: number; stdout: string; stderr: string } {
    try {
      const stdout = execFileSync(
        process.execPath,
        [SCRIPT, "--version", version, "--changelog", changelog],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
      );
      return { status: 0, stdout, stderr: "" };
    } catch (error) {
      const err = error as { status?: number; stdout?: string | Buffer; stderr?: string | Buffer };
      return {
        status: err.status ?? 1,
        stdout: String(err.stdout ?? ""),
        stderr: String(err.stderr ?? ""),
      };
    }
  }

  it("fails a prod check while the current version heading is still a pre-release", () => {
    const changelog = writeChangelog(`## [Unreleased]

## [0.3.5] - 2026-12-08 (pre-release)

Pre-release line for 0.3.5.

## [0.3.4] - 2026-12-08

Released.
`);
    const result = run(changelog, "0.3.5");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Prod build refused for version 0.3.5.");
    expect(result.stderr).toContain("## [0.3.5] - 2026-12-08 (pre-release)");
    expect(result.stderr).toContain('Remove the "(pre-release)" marker');
    expect(result.stderr).toContain("official release notes");
  });

  it("passes once the current version heading no longer says pre-release", () => {
    const changelog = writeChangelog(`## [0.3.5] - 2026-12-08

Notes.

## [0.3.4] - 2026-09-28 (pre-release)

Old line.
`);
    const result = run(changelog, "0.3.5");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("CHANGELOG.md release check passed for 0.3.5.");
  });

  it("ignores a pre-release heading for a different version", () => {
    const changelog = writeChangelog(`## [0.3.5] - 2026-12-08 (pre-release)

Pre-release line for 0.3.5.
`);
    const result = run(changelog, "0.3.4");
    expect(result.status).toBe(0);
  });
});
