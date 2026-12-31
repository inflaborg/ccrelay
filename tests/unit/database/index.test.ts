/**
 * Unit tests for LogDatabase wrapper behavior that does not belong to a driver.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { LogDatabase, getDatabase, resetDatabase, type RequestLog } from "@/database";

vi.mock("@/database/drivers/sqlite/cli", async importOriginal => {
  const actual = await importOriginal<typeof import("@/database/drivers/sqlite/cli")>();
  return {
    ...actual,
    // eslint-disable-next-line @typescript-eslint/naming-convention
    SqliteCliDriver: vi.fn(function () {
      return {
        initialize: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
        insertLog: vi.fn(),
        insertLogPending: vi.fn(),
        updateLogCompleted: vi.fn(),
        writeBatch: vi.fn().mockResolvedValue(undefined),
        queryLogs: vi.fn().mockResolvedValue({ logs: [], total: 0 }),
        getLogById: vi.fn().mockResolvedValue(null),
        deleteLogs: vi.fn().mockResolvedValue(undefined),
        clearAllLogs: vi.fn().mockResolvedValue(undefined),
        clearAllMetrics: vi.fn().mockResolvedValue(undefined),
        getStats: vi.fn().mockResolvedValue({
          totalLogs: 0,
          successCount: 0,
          errorCount: 0,
          avgDuration: 0,
          byProvider: {},
        }),
        cleanOldLogs: vi.fn().mockResolvedValue(undefined),
        forceFlush: vi.fn(),
        setLogsEnabled: vi.fn(),
        enabled: true,
        logsEnabled: true,
      };
    }),
  };
});

describe("database: LogDatabase", () => {
  let db: LogDatabase;

  beforeEach(() => {
    vi.clearAllMocks();
    db = new LogDatabase("/tmp/test-ccrelay-logs.db");
  });

  afterEach(() => {
    void db.close();
    resetDatabase();
  });

  it("enables the database after initialize(true)", async () => {
    await db.initialize(true);
    expect(db.enabled).toBe(true);
  });

  it("does not enable the database after initialize(false)", async () => {
    await db.initialize(false);
    expect(db.enabled).toBe(false);
    db.insertLog({
      timestamp: Date.now(),
      providerId: "test",
      providerName: "Test Provider",
      method: "POST",
      path: "/v1/messages",
      duration: 100,
      success: true,
    });
  });

  it("closes the database connection", async () => {
    await db.initialize(true);
    await db.close();
    expect(db.enabled).toBe(false);
  });

  it("allows close to be called twice", async () => {
    await db.initialize(true);
    await db.close();
    await db.close();
    expect(db.enabled).toBe(false);
  });

  it("returns the same singleton from getDatabase", () => {
    expect(getDatabase()).toBe(getDatabase());
  });

  describe("retention policy and body cap", () => {
    type MockDriver = {
      insertLog: ReturnType<typeof vi.fn>;
      insertLogPending: ReturnType<typeof vi.fn>;
      updateLogCompleted: ReturnType<typeof vi.fn>;
      cleanOldLogs: ReturnType<typeof vi.fn>;
    };
    const driverOf = (d: LogDatabase) => (d as unknown as { driver: MockDriver }).driver;

    it("truncates stored bodies to maxBodyBytes before they reach the driver", async () => {
      await db.initialize(true, true);
      db.setRetentionPolicy({ maxAgeDays: 30, maxRows: 10000, maxSizeMB: 256 }, 16);

      db.insertLog({
        timestamp: Date.now(),
        providerId: "p",
        providerName: "P",
        method: "POST",
        path: "/v1/messages",
        duration: 1,
        success: true,
        requestBody: "r".repeat(40),
      });
      db.updateLogCompleted("c1", 200, "s".repeat(40), 1, true, undefined, "o".repeat(16));

      const driver = driverOf(db);
      const inserted = driver.insertLog.mock.calls[0][0] as RequestLog;
      expect(inserted.requestBody).toBe(`${"r".repeat(16)}\n…[truncated 24 bytes]`);
      const args = driver.updateLogCompleted.mock.calls[0];
      expect(args[2]).toBe(`${"s".repeat(16)}\n…[truncated 24 bytes]`);
      expect(args[6]).toBe("o".repeat(16));
    });

    it("keeps an analyzable tail for both copies of a large pending request", async () => {
      await db.initialize(true, true);
      db.setRetentionPolicy({ maxAgeDays: 30, maxRows: 10000, maxSizeMB: 256 }, 1024);
      const body = JSON.stringify({
        input: [
          { role: "user", content: "A".repeat(1200) },
          { role: "user", content: "latest" },
        ],
      });
      db.insertLogPending({
        timestamp: Date.now(),
        providerId: "p",
        providerName: "P",
        method: "POST",
        path: "/responses",
        duration: 0,
        success: false,
        requestBody: body,
        originalRequestBody: body,
      });
      const driver = driverOf(db);
      const stored = driver.insertLogPending.mock.calls[0][0] as RequestLog;
      for (const preview of [stored.requestBody, stored.originalRequestBody]) {
        expect(Buffer.byteLength(preview!)).toBeLessThanOrEqual(1024);
        expect(JSON.parse(preview!)).toHaveProperty("input.1.content", "latest");
      }
    });

    it("runMaintenance passes the configured retention to the driver", async () => {
      await db.initialize(true);
      const policy = { maxAgeDays: 7, maxRows: 500, maxSizeMB: 64 };
      db.setRetentionPolicy(policy, 0);

      await db.runMaintenance();

      expect(driverOf(db).cleanOldLogs).toHaveBeenCalledWith(policy);
    });
  });
});
