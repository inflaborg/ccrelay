import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResponseLogger } from "@/server/responseLogger";
import { createSqliteDriver } from "@/database/drivers/sqlite/factory";
import type { DatabaseDriver, RequestLog } from "@/database/types";

function nativeAvailable(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/naming-convention -- probe better-sqlite3 availability
    const BetterSqlite3Ctor = require("better-sqlite3") as new (path: string) => { close(): void };
    const db = new BetterSqlite3Ctor(":memory:");
    db.close();
    return true;
  } catch {
    return false;
  }
}

function sqlite3Available(): boolean {
  try {
    execFileSync("sqlite3", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const cases = [
  { kind: "native" as const, available: nativeAvailable() },
  { kind: "cli" as const, available: sqlite3Available() },
];

function sampleLog(overrides: Partial<RequestLog> = {}): RequestLog {
  return {
    timestamp: Date.now(),
    providerId: "p1",
    providerName: "Provider",
    method: "POST",
    path: "/v1/messages",
    duration: 100,
    success: true,
    clientId: `c-${Math.random().toString(16).slice(2)}`,
    requestBody: '{"hello":"world"}',
    responseBody: '{"ok":true}',
    apiKeyId: "key-1",
    status: "completed",
    ...overrides,
  };
}

async function waitForQuery(
  driver: DatabaseDriver,
  predicate: (result: { logs: RequestLog[]; total: number }) => boolean
): Promise<{ logs: RequestLog[]; total: number }> {
  driver.forceFlush();
  let latest = { logs: [] as RequestLog[], total: 0 };
  await vi.waitFor(async () => {
    latest = await driver.queryLogs({ limit: 100 });
    expect(predicate(latest)).toBe(true);
  });
  return latest;
}

for (const { kind, available } of cases) {
  describe.skipIf(!available)(`SQLite driver contract: ${kind}`, () => {
    let dbPath: string;
    let driver: DatabaseDriver;

    afterEach(async () => {
      if (driver) {
        await driver.close();
      }
      for (const suffix of ["", "-wal", "-shm"]) {
        try {
          fs.unlinkSync(`${dbPath}${suffix}`);
        } catch {
          // ignore
        }
      }
    });

    async function open(logsEnabled = true): Promise<DatabaseDriver> {
      dbPath = path.join(os.tmpdir(), `ccrelay-contract-${kind}-${Date.now()}-${Math.random()}.db`);
      driver = createSqliteDriver({ type: "sqlite", path: dbPath, driver: kind });
      await driver.initialize({ migrationChoice: "migrate", logsEnabled });
      return driver;
    }

    it("reads back inserted fields including bodies and apiKeyId", async () => {
      await open(true);
      const log = sampleLog({ clientId: "client-readback" });
      driver.insertLog(log);
      const { logs } = await waitForQuery(driver, result => result.total === 1);
      const stored = await driver.getLogById(logs[0].id!);
      expect(stored?.providerId).toBe("p1");
      expect(stored?.method).toBe("POST");
      expect(stored?.path).toBe("/v1/messages");
      expect(stored?.requestBody).toBe('{"hello":"world"}');
      expect(stored?.responseBody).toBe('{"ok":true}');
      await vi.waitFor(async () => {
        const usage = await driver.getApiKeyUsage();
        expect(usage.find(row => row.apiKeyId === "key-1")?.count).toBe(1);
      });
    });

    it("updates a pending log to completed", async () => {
      await open(true);
      driver.insertLogPending(
        sampleLog({ clientId: "client-pending", status: "pending", success: false, duration: 0 })
      );
      await waitForQuery(driver, result => result.logs[0]?.status === "pending");
      driver.updateLogCompleted(
        "client-pending",
        200,
        '{"done":true}',
        42,
        true,
        undefined,
        undefined,
        3,
        5,
        1,
        12
      );
      const { logs } = await waitForQuery(
        driver,
        result => result.logs[0]?.status === "completed" && result.logs[0]?.statusCode === 200
      );
      const stored = await driver.getLogById(logs[0].id!);
      expect(stored?.duration).toBe(42);
      expect(stored?.inputTokens).toBe(3);
      expect(stored?.outputTokens).toBe(5);
      expect(stored?.ttfb).toBe(12);
      expect(stored?.responseBody).toBe('{"done":true}');
    });

    it("persists final Responses stream counters for both log lists and dashboard totals", async () => {
      await open(true);
      const clientId = "responses-stream";
      driver.insertLogPending(
        sampleLog({ clientId, path: "/responses", status: "pending", success: false })
      );
      await waitForQuery(driver, result => result.logs[0]?.status === "pending");
      new ResponseLogger(driver).logResponse(
        clientId,
        120,
        200,
        [
          Buffer.from('event: response.completed\ndata: {"response":{"us'),
          Buffer.from(
            'age":{"input_tokens":100,"output_tokens":12,"input_tokens_details":{"cached_tokens":70}}}}\n\n'
          ),
        ],
        undefined
      );
      const { logs } = await waitForQuery(driver, result => result.logs[0]?.status === "completed");
      expect(logs[0]).toMatchObject({ inputTokens: 100, outputTokens: 12, cacheTokens: 70 });
      // CLI writes the request and metric via separate queued statements.
      await vi.waitFor(async () => {
        expect(await driver.getStats()).toMatchObject({
          totalInputTokens: 100,
          totalOutputTokens: 12,
          totalCacheTokens: 70,
        });
      });
    });

    it.each(["timeout", "cancelled"] as const)("records updateLogStatus %s", async status => {
      await open(true);
      driver.insertLogPending(sampleLog({ clientId: `client-${status}`, status: "pending" }));
      await waitForQuery(driver, result => result.total === 1);
      driver.updateLogStatus(`client-${status}`, status, 503, 15, status);
      const { logs } = await waitForQuery(driver, result => result.logs[0]?.status === status);
      expect(logs[0]?.statusCode).toBe(503);
      expect(logs[0]?.errorMessage).toBe(status);
    });

    it("filters by providerId", async () => {
      await open(true);
      driver.insertLog(sampleLog({ providerId: "keep", clientId: "keep" }));
      driver.insertLog(sampleLog({ providerId: "drop", clientId: "drop" }));
      await waitForQuery(driver, result => result.total === 2);
      const filtered = await driver.queryLogs({ providerId: "keep" });
      expect(filtered.total).toBe(1);
      expect(filtered.logs[0]?.providerId).toBe("keep");
    });

    it("filters by method", async () => {
      await open(true);
      driver.insertLog(sampleLog({ method: "POST", clientId: "post" }));
      driver.insertLog(sampleLog({ method: "GET", path: "/v1/models", clientId: "get" }));
      await waitForQuery(driver, result => result.total === 2);
      const filtered = await driver.queryLogs({ method: "GET" });
      expect(filtered.logs.map(log => log.clientId)).toEqual(["get"]);
    });

    it("filters by pathPattern", async () => {
      await open(true);
      driver.insertLog(sampleLog({ path: "/v1/messages", clientId: "msg" }));
      driver.insertLog(sampleLog({ path: "/v1/models", method: "GET", clientId: "models" }));
      await waitForQuery(driver, result => result.total === 2);
      const filtered = await driver.queryLogs({ pathPattern: "messages" });
      expect(filtered.logs.map(log => log.clientId)).toEqual(["msg"]);
    });

    it("filters by duration range", async () => {
      await open(true);
      driver.insertLog(sampleLog({ duration: 10, clientId: "fast" }));
      driver.insertLog(sampleLog({ duration: 50, clientId: "mid" }));
      driver.insertLog(sampleLog({ duration: 90, clientId: "slow" }));
      await waitForQuery(driver, result => result.total === 3);
      const filtered = await driver.queryLogs({ minDuration: 20, maxDuration: 80 });
      expect(filtered.logs.map(log => log.clientId)).toEqual(["mid"]);
    });

    it("filters by hasError true and false", async () => {
      await open(true);
      driver.insertLog(sampleLog({ success: true, clientId: "ok" }));
      driver.insertLog(sampleLog({ success: false, clientId: "bad" }));
      await waitForQuery(driver, result => result.total === 2);
      const errors = await driver.queryLogs({ hasError: true });
      const ok = await driver.queryLogs({ hasError: false });
      expect(errors.logs.map(log => log.clientId)).toEqual(["bad"]);
      expect(ok.logs.map(log => log.clientId)).toEqual(["ok"]);
    });

    it("filters by startTime and endTime", async () => {
      await open(true);
      driver.insertLog(sampleLog({ timestamp: 1_000, clientId: "early" }));
      driver.insertLog(sampleLog({ timestamp: 2_000, clientId: "mid" }));
      driver.insertLog(sampleLog({ timestamp: 3_000, clientId: "late" }));
      await waitForQuery(driver, result => result.total === 3);
      const filtered = await driver.queryLogs({ startTime: 1_500, endTime: 2_500 });
      expect(filtered.logs.map(log => log.clientId)).toEqual(["mid"]);
    });

    it("paginates without changing total", async () => {
      await open(true);
      driver.insertLog(sampleLog({ timestamp: 1, clientId: "a" }));
      driver.insertLog(sampleLog({ timestamp: 2, clientId: "b" }));
      driver.insertLog(sampleLog({ timestamp: 3, clientId: "c" }));
      await waitForQuery(driver, result => result.total === 3);
      const page = await driver.queryLogs({ limit: 1, offset: 1 });
      expect(page.total).toBe(3);
      expect(page.logs).toHaveLength(1);
      expect(page.logs[0]?.clientId).toBe("b");
    });

    it("breaks timestamp ties by newest ID and keeps later arrivals off older pages", async () => {
      await open(true);
      for (const clientId of ["first", "second", "third"]) {
        driver.insertLog(sampleLog({ timestamp: 1000, clientId }));
      }
      await waitForQuery(driver, result => result.total === 3);
      const first = await driver.queryLogs({ limit: 2, offset: 0 });
      expect(first.logs.map(row => row.clientId)).toEqual(["third", "second"]);
      driver.insertLog(sampleLog({ timestamp: 1001, clientId: "new" }));
      await waitForQuery(driver, result => result.total === 4);
      const last = await driver.queryLogs({
        limit: 2,
        offset: 2,
        endTime: first.logs[0].timestamp,
      });
      expect(last.total).toBe(3);
      expect(last.logs.map(row => row.clientId)).toEqual(["first"]);
    });

    it("reports storage usage, per-provider outcomes and separate metrics retention", async () => {
      await open(true);
      const old = Date.now() - 10 * 86400000;
      driver.insertLog(
        sampleLog({ timestamp: old, clientId: "old", success: false, statusCode: 429 })
      );
      driver.insertLog(sampleLog({ clientId: "new", success: true, statusCode: 200 }));
      await waitForQuery(driver, r => r.total === 2);
      const summary = await driver.storageSummary();
      expect(summary.count).toBe(2);
      expect(summary.oldest).toBe(old);
      expect(summary.liveBytes).toBeGreaterThan(0);
      expect((await driver.getStats()).health?.p1).toMatchObject({
        completed: 2,
        succeeded: 1,
        rateLimited: 1,
      });
      expect(
        await driver.cleanOldLogs({ maxAgeDays: 1, metricsMaxAgeDays: 0, maxRows: 0, maxSizeMB: 0 })
      ).toMatchObject({ deletedByAge: 1 });
      expect((await driver.storageSummary()).count).toBe(1);
      expect((await driver.getStats()).totalLogs).toBe(2);
      expect(
        await driver.cleanOldLogs({ maxAgeDays: 0, metricsMaxAgeDays: 1, maxRows: 0, maxSizeMB: 0 })
      ).toMatchObject({ deletedMetrics: 1 });
      expect((await driver.getStats()).totalLogs).toBe(1);
    });

    it("returns stats that match inserted rows", async () => {
      await open(true);
      driver.insertLog(sampleLog({ success: true, clientId: "ok" }));
      driver.insertLog(sampleLog({ success: false, clientId: "bad" }));
      driver.forceFlush();
      await vi.waitFor(async () => {
        const stats = await driver.getStats();
        expect(stats.totalLogs).toBe(2);
        expect(stats.successCount).toBe(1);
        expect(stats.errorCount).toBe(1);
      });
    });

    it("deletes only the requested ids", async () => {
      await open(true);
      driver.insertLog(sampleLog({ clientId: "keep" }));
      driver.insertLog(sampleLog({ clientId: "drop" }));
      const { logs } = await waitForQuery(driver, result => result.total === 2);
      const drop = logs.find(log => log.clientId === "drop");
      await driver.deleteLogs([drop!.id!]);
      const remaining = await driver.queryLogs({ limit: 10 });
      expect(remaining.total).toBe(1);
      expect(remaining.logs[0]?.clientId).toBe("keep");
    });

    it("clearAllLogs keeps metrics and clearAllMetrics clears them", async () => {
      await open(true);
      driver.insertLog(sampleLog({ clientId: "row" }));
      await waitForQuery(driver, result => result.total === 1);
      await vi.waitFor(async () => {
        expect((await driver.getStats()).totalLogs).toBe(1);
      });
      await driver.clearAllLogs();
      expect((await driver.queryLogs({})).total).toBe(0);
      expect((await driver.getStats()).totalLogs).toBe(1);
      await driver.clearAllMetrics();
      expect((await driver.getStats()).totalLogs).toBe(0);
    });

    it("cleanOldLogs deletes rows older than maxAgeDays", async () => {
      await open(true);
      const day = 24 * 60 * 60 * 1000;
      driver.insertLog(sampleLog({ timestamp: Date.now() - 8 * day, clientId: "old" }));
      driver.insertLog(sampleLog({ timestamp: Date.now() - 6 * day, clientId: "recent" }));
      await waitForQuery(driver, result => result.total === 2);
      await driver.cleanOldLogs({ maxAgeDays: 7, maxRows: 0, maxSizeMB: 0 });
      const remaining = await driver.queryLogs({ limit: 10 });
      expect(remaining.logs.map(log => log.clientId)).toEqual(["recent"]);
    });

    it("round-trips special characters and a body larger than 1 MB", async () => {
      await open(true);
      const special = "quote ' newline\n emoji 😀 中文 slash \\";
      const large = "x".repeat(1024 * 1024 + 10);
      driver.insertLog(
        sampleLog({
          clientId: "special'id",
          providerName: "O'Reilly",
          path: "/v1/messages/'quoted'",
          errorMessage: "fail 'now'",
          requestHeaders: '{"x-note":"it\'s"}',
          requestBody: special,
          responseBody: large,
        })
      );
      const { logs } = await waitForQuery(driver, result => result.total === 1);
      const stored = await driver.getLogById(logs[0].id!);
      expect(stored?.clientId).toBe("special'id");
      expect(stored?.providerName).toBe("O'Reilly");
      expect(stored?.path).toBe("/v1/messages/'quoted'");
      expect(stored?.errorMessage).toBe("fail 'now'");
      expect(stored?.requestHeaders).toBe('{"x-note":"it\'s"}');
      expect(stored?.requestBody).toBe(special);
      expect(stored?.responseBody).toBe(large);
    });

    it("skips body logs when logsEnabled is false but still writes metrics", async () => {
      await open(false);
      driver.insertLog(sampleLog({ clientId: "metrics-only" }));
      driver.forceFlush();
      await vi.waitFor(async () => {
        expect((await driver.getStats()).totalLogs).toBe(1);
      });
      expect((await driver.queryLogs({})).total).toBe(0);
    });
  });
}
