import { describe, expect, it, vi } from "vitest";
import { PostgresDriver } from "@/database/drivers/postgres/driver";

// Contract test only. Never open a real database or read user settings.
function driverWithMockPool() {
  const driver = new PostgresDriver({
    type: "postgres",
    host: "example.invalid",
    port: 5432,
    database: "test",
    user: "test",
    password: "",
  });
  const run = (sql: string, _params?: unknown[]) =>
    Promise.resolve({
      rows: sql.includes(" AS oldest") ? [{ count: "8", oldest: "100" }] : [],
      rowCount: 2,
    });
  const query = vi.fn(run);
  const release = vi.fn();
  const poolQuery = vi.fn(run);
  Object.assign(driver, {
    isInitialized: true,
    _logsEnabled: true,
    pool: { query: poolQuery, connect: () => Promise.resolve({ query, release }) },
  });
  return { driver, query, release, poolQuery };
}
describe("PostgreSQL metrics contract", () => {
  it("uses the integer success column and stores batch metrics in the same transaction", async () => {
    const { driver, query, poolQuery, release } = driverWithMockPool();
    await driver.writeBatch([
      {
        timestamp: 500,
        providerId: "one",
        providerName: "First",
        path: "/v1/responses",
        method: "POST",
        duration: 102,
        success: true,
        totalMs: 102,
        upstreamTtfbMs: 10,
      },
    ]);
    expect(poolQuery).not.toHaveBeenCalled();
    expect(query.mock.calls[0][0]).toBe("BEGIN");
    expect(query.mock.calls[1][1]?.[12]).toBe(1);
    expect(query.mock.calls[2][1]?.[10]).toBe(1);
    expect(query.mock.calls[2][1]?.slice(-4)).toEqual([null, 10, null, 102]);
    expect(query.mock.calls[3][0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
    await driver.getStats();
    await driver.getProviderStats("one");
    const sql = poolQuery.mock.calls.map(([text]) => text).join("\n");
    expect(sql).not.toMatch(/WHEN success (THEN|= (true|false))/i);
    expect(sql).toContain("success = 1");
  });
  it("reports storage and honors independent metrics retention with timestamp ties", async () => {
    const { driver, poolQuery } = driverWithMockPool();
    expect(await driver.storageSummary()).toEqual({ count: 8, oldest: 100 });
    expect(
      await driver.cleanOldLogs({ maxRows: 5, maxSizeMB: 0, maxAgeDays: 30, metricsMaxAgeDays: 0 })
    ).toEqual({ deletedByAge: 2, deletedByRows: 2, deletedBySize: 0, deletedMetrics: 0 });
    expect(poolQuery).toHaveBeenCalledTimes(3);
    const [sql, params] = poolQuery.mock.calls[2];
    expect(sql).toContain("ORDER BY timestamp DESC, id DESC");
    expect(params).toEqual([4]);
  });
});
