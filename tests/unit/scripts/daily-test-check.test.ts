/* eslint-disable @typescript-eslint/naming-convention -- script JSON uses should_run */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = path.join(process.cwd(), "scripts/daily-test-check.mjs");

describe("daily-test-check", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function tempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-daily-check-"));
    dirs.push(dir);
    return dir;
  }

  function git(repo: string, args: string[]): string {
    return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  }

  function initRepo(): string {
    const repo = tempDir();
    git(repo, ["init"]);
    git(repo, ["config", "user.name", "Test"]);
    git(repo, ["config", "user.email", "test@example.com"]);
    fs.writeFileSync(path.join(repo, "app.ts"), "export const n = 1;\n");
    git(repo, ["add", "app.ts"]);
    git(repo, ["commit", "-m", "init"]);
    return repo;
  }

  function run(repo: string, extra: string[] = []): { should_run: boolean; reason: string } {
    const stdout = execFileSync(
      process.execPath,
      [SCRIPT, "--repo", repo, "--commit", git(repo, ["rev-parse", "HEAD"]), ...extra],
      { encoding: "utf8" }
    );
    return JSON.parse(stdout) as { should_run: boolean; reason: string };
  }

  it("runs on manual trigger", () => {
    const repo = initRepo();
    expect(run(repo, ["--manual"]).reason).toBe("manual");
  });

  it("runs when status.json is missing or invalid", () => {
    const repo = initRepo();
    expect(run(repo).reason).toBe("missing-status");
    const status = path.join(tempDir(), "status.json");
    fs.writeFileSync(status, "{not json");
    expect(run(repo, ["--status", status]).reason).toBe("missing-status");
  });

  it("runs when the previous result was error", () => {
    const repo = initRepo();
    const status = path.join(tempDir(), "status.json");
    fs.writeFileSync(
      status,
      JSON.stringify({ result: "error", commit: git(repo, ["rev-parse", "HEAD"]) })
    );
    expect(run(repo, ["--status", status]).reason).toBe("previous-error");
  });

  it("runs when the previous commit is not in history", () => {
    const repo = initRepo();
    const status = path.join(tempDir(), "status.json");
    fs.writeFileSync(status, JSON.stringify({ result: "passed", commit: "deadbeef".repeat(5) }));
    expect(run(repo, ["--status", status]).reason).toBe("unknown-commit");
  });

  it("runs when code files changed", () => {
    const repo = initRepo();
    const previous = git(repo, ["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(repo, "app.ts"), "export const n = 2;\n");
    git(repo, ["add", "app.ts"]);
    git(repo, ["commit", "-m", "code"]);
    const status = path.join(tempDir(), "status.json");
    fs.writeFileSync(status, JSON.stringify({ result: "passed", commit: previous }));
    expect(run(repo, ["--status", status])).toEqual(
      expect.objectContaining({ should_run: true, reason: "code-changed" })
    );
  });

  it("skips when only markdown or docs changed", () => {
    const repo = initRepo();
    const previous = git(repo, ["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(repo, "README.md"), "docs only\n");
    fs.mkdirSync(path.join(repo, "docs"));
    fs.writeFileSync(path.join(repo, "docs", "note.txt"), "image sidecar\n");
    git(repo, ["add", "README.md", "docs/note.txt"]);
    git(repo, ["commit", "-m", "docs"]);
    const status = path.join(tempDir(), "status.json");
    fs.writeFileSync(status, JSON.stringify({ result: "failed", commit: previous }));
    expect(run(repo, ["--status", status])).toEqual(
      expect.objectContaining({ should_run: false, reason: "unchanged" })
    );
  });
});
