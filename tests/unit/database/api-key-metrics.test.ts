import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { SqliteNativeDriver } from "@/database/drivers/sqlite/native";
import { runSqliteStartupMigration } from "@/database/migration";
import { METRICS_TABLE, MIGRATIONS_TABLE, TABLE } from "@/database/schema";

function isBetterSqlite3AvailableForNode(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/naming-convention
    const BetterSqlite3Ctor = require("better-sqlite3") as new (p: string) => { close(): void };
    const db = new BetterSqlite3Ctor(":memory:");
    db.close();
    return true;
  } catch {
    return false;
  }
}

const nativeForNode = isBetterSqlite3AvailableForNode();

describe.skipIf(!nativeForNode)("API key metrics", () => {
  let tmpDir: string;
  let dbPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ccrelay-apikey-metrics-"));
    dbPath = path.join(tmpDir, "logs.db");
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function openDb() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/naming-convention
    const BetterSqlite3 = require("better-sqlite3") as typeof import("better-sqlite3");
    return new BetterSqlite3(dbPath);
  }

  it("migration v8 adds api_key_id to request_metrics", () => {
    const db = openDb();
    db.exec(`
      CREATE TABLE ${TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp INTEGER NOT NULL,
        provider_id TEXT NOT NULL,
        provider_name TEXT NOT NULL,
        method TEXT NOT NULL,
        path TEXT NOT NULL,
        duration INTEGER NOT NULL,
        success INTEGER NOT NULL
      );
      CREATE TABLE ${METRICS_TABLE} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp INTEGER NOT NULL,
        provider_id TEXT NOT NULL,
        provider_name TEXT NOT NULL,
        model TEXT,
        client_id TEXT,
        input_tokens INTEGER,
        output_tokens INTEGER,
        cache_tokens INTEGER,
        ttfb INTEGER,
        duration INTEGER,
        success INTEGER,
        status_code INTEGER
      );
      CREATE TABLE ${MIGRATIONS_TABLE} (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
      INSERT INTO ${MIGRATIONS_TABLE} (version, name, applied_at) VALUES
        (1, 'baseline_v2', 1),
        (2, 'split_metrics', 1),
        (3, 'add_headers', 1),
        (4, 'log_token_redundancy', 1),
        (5, 'timing_phases', 1),
        (6, 'service_meta', 1),
        (7, 'model_alias_registry', 1);
    `);
    runSqliteStartupMigration(
      dbPath,
      sql => (db.prepare(sql).get() as { c?: number } | undefined)?.c,
      sql => db.prepare(sql).all() as Array<Record<string, unknown>>,
      sql => {
        db.exec(sql);
      },
      () => {
        /* no inserts */
      },
      "migrate"
    );
    const col = db
      .prepare(
        `SELECT COUNT(*) as c FROM pragma_table_info('${METRICS_TABLE}') WHERE name='api_key_id'`
      )
      .get() as { c: number };
    expect(col.c).toBe(1);
    const version = db.prepare(`SELECT MAX(version) as v FROM ${MIGRATIONS_TABLE}`).get() as {
      v: number;
    };
    expect(version.v).toBe(8);
    db.close();
  });

  it("records per-key usage and detail stats", async () => {
    const driver = new SqliteNativeDriver({ type: "sqlite", path: dbPath });
    await driver.initialize({ logsEnabled: false });
    driver.insertLogPending({
      timestamp: Date.now(),
      providerId: "glm",
      providerName: "GLM",
      method: "POST",
      path: "/v1/messages",
      duration: 0,
      success: false,
      clientId: "c1",
      status: "pending",
      model: "glm-5",
      apiKeyId: "key_1",
    });
    driver.updateLogCompleted("c1", 200, undefined, 40, true, undefined, undefined, 10, 4, 2);

    const usage = await driver.getApiKeyUsage();
    expect(usage).toHaveLength(1);
    expect(usage[0]?.apiKeyId).toBe("key_1");
    expect(usage[0]?.count).toBe(1);
    expect(usage[0]?.successCount).toBe(1);
    expect(usage[0]?.totalInputTokens).toBe(10);
    expect(usage[0]?.totalOutputTokens).toBe(4);
    expect(usage[0]?.totalCacheTokens).toBe(2);

    const stats = await driver.getApiKeyStats("key_1");
    expect(stats.count).toBe(1);
    expect(stats.providerBreakdown[0]?.providerId).toBe("glm");
    expect(stats.modelBreakdown[0]?.model).toBe("glm-5");
    expect(stats.dailyBreakdown).toHaveLength(1);

    await driver.clearAllMetrics();
    expect(await driver.getApiKeyUsage()).toEqual([]);
    await driver.close();
  });
});
