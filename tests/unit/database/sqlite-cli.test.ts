/**
 * Unit tests for SQLite CLI driver lookup and uninitialized behavior.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as cp from "child_process";
import { SqliteCliDriver, resolveSqlite3ExecutableFromEnv } from "@/database/drivers/sqlite/cli";

vi.mock("child_process", () => ({
  spawn: vi.fn(),
  execSync: vi.fn().mockReturnValue("/usr/bin/sqlite3"),
}));

describe("resolveSqlite3ExecutableFromEnv", () => {
  it("returns first non-empty line from PATH resolver output", () => {
    vi.mocked(cp.execSync).mockReturnValueOnce("/opt/bin/sqlite3\n");
    expect(resolveSqlite3ExecutableFromEnv()).toBe("/opt/bin/sqlite3");
  });

  it("returns null when resolver throws", () => {
    vi.mocked(cp.execSync).mockImplementationOnce(() => {
      throw new Error("not found");
    });
    expect(resolveSqlite3ExecutableFromEnv()).toBeNull();
  });
});

describe("SqliteCliDriver", () => {
  let driver: SqliteCliDriver;

  beforeEach(() => {
    vi.clearAllMocks();
    driver = new SqliteCliDriver({
      type: "sqlite",
      path: ":memory:",
    });
  });

  afterEach(async () => {
    try {
      await driver.close();
    } catch {
      // Ignore cleanup errors
    }
  });

  it("starts disabled", () => {
    expect(driver.enabled).toBe(false);
  });

  it("returns empty query results when not enabled", async () => {
    expect(await driver.queryLogs({})).toEqual({ logs: [], total: 0 });
  });

  it("returns empty stats when not enabled", async () => {
    const stats = await driver.getStats();
    expect(stats.totalLogs).toBe(0);
    expect(stats.successCount).toBe(0);
    expect(stats.errorCount).toBe(0);
  });

  it("returns null from getLogById when not enabled", async () => {
    expect(await driver.getLogById(1)).toBeNull();
  });

  it("does not throw on mutating calls when not enabled", async () => {
    await expect(driver.deleteLogs([1, 2, 3])).resolves.toBeUndefined();
    await expect(driver.clearAllLogs()).resolves.toBeUndefined();
    await expect(driver.cleanOldLogs()).resolves.toBeUndefined();
    await expect(driver.close()).resolves.toBeUndefined();
  });
});
