import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = path.join(process.cwd(), "scripts/daily-test-report.mjs");

function vitestReport(opts: {
  total: number;
  passed: number;
  failed: number;
  skipped?: number;
  failedName?: string;
}): unknown {
  return {
    numTotalTests: opts.total,
    numPassedTests: opts.passed,
    numFailedTests: opts.failed,
    numPendingTests: opts.skipped ?? 0,
    numTodoTests: 0,
    testResults: [
      {
        startTime: 0,
        endTime: 12,
        assertionResults: opts.failedName
          ? [{ fullName: opts.failedName, title: opts.failedName, status: "failed" }]
          : [{ fullName: "ok", title: "ok", status: "passed" }],
      },
    ],
  };
}

describe("daily-test-report", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function tempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-daily-report-"));
    dirs.push(dir);
    return dir;
  }

  function writeJson(dir: string, name: string, value: unknown): string {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
    return file;
  }

  function run(args: string[]): void {
    execFileSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
  }

  it("writes a passed report and badge", () => {
    const dir = tempDir();
    const out = path.join(dir, "out");
    run([
      "--outcomes",
      writeJson(dir, "outcomes.json", {
        format: "success",
        lint: "success",
        unit: "success",
        integration: "success",
      }),
      "--unit",
      writeJson(dir, "unit.json", vitestReport({ total: 10, passed: 10, failed: 0 })),
      "--integration",
      writeJson(dir, "integration.json", vitestReport({ total: 4, passed: 4, failed: 0 })),
      "--commit",
      "abc1234deadbeef",
      "--run-url",
      "https://example.test/run/1",
      "--finished-at",
      "2026-12-27T10:25:00Z",
      "--out-dir",
      out,
    ]);

    const status = JSON.parse(fs.readFileSync(path.join(out, "status.json"), "utf8")) as {
      result: string;
    };
    const badge = JSON.parse(fs.readFileSync(path.join(out, "badge.json"), "utf8")) as {
      message: string;
      color: string;
    };
    expect(status.result).toBe("passed");
    expect(badge.message).toBe("14 passed (2026-12-27)");
    expect(badge.color).toBe("green");
  });

  it("writes a failed report with failed test names only", () => {
    const dir = tempDir();
    const out = path.join(dir, "out");
    run([
      "--outcomes",
      writeJson(dir, "outcomes.json", {
        format: "success",
        lint: "success",
        unit: "failure",
        integration: "success",
      }),
      "--unit",
      writeJson(
        dir,
        "unit.json",
        vitestReport({ total: 2, passed: 1, failed: 1, failedName: "queue retries 429" })
      ),
      "--integration",
      writeJson(dir, "integration.json", vitestReport({ total: 1, passed: 1, failed: 0 })),
      "--commit",
      "abc1234deadbeef",
      "--run-url",
      "https://example.test/run/2",
      "--finished-at",
      "2026-12-27T10:25:00Z",
      "--out-dir",
      out,
    ]);

    const badge = JSON.parse(fs.readFileSync(path.join(out, "badge.json"), "utf8")) as {
      message: string;
      color: string;
    };
    const readme = fs.readFileSync(path.join(out, "README.md"), "utf8");
    expect(badge.message).toBe("1 failed (2026-12-27)");
    expect(badge.color).toBe("red");
    expect(readme).toContain("queue retries 429");
    expect(readme).not.toContain("AssertionError");
  });

  it("marks a lint-only failure", () => {
    const dir = tempDir();
    const out = path.join(dir, "out");
    run([
      "--outcomes",
      writeJson(dir, "outcomes.json", {
        format: "success",
        lint: "failure",
        unit: "success",
        integration: "success",
      }),
      "--unit",
      writeJson(dir, "unit.json", vitestReport({ total: 1, passed: 1, failed: 0 })),
      "--integration",
      writeJson(dir, "integration.json", vitestReport({ total: 1, passed: 1, failed: 0 })),
      "--commit",
      "abc1234deadbeef",
      "--run-url",
      "https://example.test/run/3",
      "--finished-at",
      "2026-12-27T10:25:00Z",
      "--out-dir",
      out,
    ]);

    const badge = JSON.parse(fs.readFileSync(path.join(out, "badge.json"), "utf8")) as {
      message: string;
    };
    expect(badge.message).toBe("lint failed (2026-12-27)");
  });

  it("marks a missing Vitest JSON as error", () => {
    const dir = tempDir();
    const out = path.join(dir, "out");
    run([
      "--outcomes",
      writeJson(dir, "outcomes.json", {
        format: "success",
        lint: "success",
        unit: "success",
        integration: "success",
      }),
      "--unit",
      writeJson(dir, "unit.json", vitestReport({ total: 1, passed: 1, failed: 0 })),
      "--commit",
      "abc1234deadbeef",
      "--run-url",
      "https://example.test/run/4",
      "--finished-at",
      "2026-12-27T10:25:00Z",
      "--out-dir",
      out,
    ]);

    const status = JSON.parse(fs.readFileSync(path.join(out, "status.json"), "utf8")) as {
      result: string;
    };
    const badge = JSON.parse(fs.readFileSync(path.join(out, "badge.json"), "utf8")) as {
      message: string;
      color: string;
    };
    expect(status.result).toBe("error");
    expect(badge.message).toBe("not completed (2026-12-27)");
    expect(badge.color).toBe("lightgrey");
  });

  it("keeps only the latest 30 history entries", () => {
    const dir = tempDir();
    const out = path.join(dir, "out");
    const previous = Array.from({ length: 30 }, (_, index) => ({
      result: "passed",
      commit: `old${index}`,
      finishedAt: `2026-12-01T00:00:${String(index).padStart(2, "0")}Z`,
      runUrl: "https://example.test/old",
    }));
    run([
      "--outcomes",
      writeJson(dir, "outcomes.json", {
        format: "success",
        lint: "success",
        unit: "success",
        integration: "success",
      }),
      "--unit",
      writeJson(dir, "unit.json", vitestReport({ total: 1, passed: 1, failed: 0 })),
      "--integration",
      writeJson(dir, "integration.json", vitestReport({ total: 1, passed: 1, failed: 0 })),
      "--commit",
      "abc1234deadbeef",
      "--run-url",
      "https://example.test/run/5",
      "--finished-at",
      "2026-12-27T10:25:00Z",
      "--history",
      writeJson(dir, "history.json", previous),
      "--out-dir",
      out,
    ]);

    const history = JSON.parse(fs.readFileSync(path.join(out, "history.json"), "utf8")) as Array<{
      commit: string;
    }>;
    expect(history).toHaveLength(30);
    expect(history[0]?.commit).toBe("abc1234deadbeef");
    expect(history[29]?.commit).toBe("old28");
  });
});
