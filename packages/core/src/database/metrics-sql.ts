/**
 * Shared SQL builders for request_metrics table (SQLite + Postgres drivers).
 */

import { METRICS_TABLE } from "./schema";
import {
  STREAM_GEN_SQL_COND,
  STREAM_PERF_SQL_COND,
  TOTAL_MS_SQL_COND,
  UPSTREAM_TTFB_SQL_COND,
} from "./stream-metrics";
import type { RequestLog } from "./types";
import { isTokenUsageRequestPath } from "../converter/paths";

/** Re-export for drivers building stats queries. */
export { STREAM_PERF_SQL_COND, STREAM_GEN_SQL_COND, UPSTREAM_TTFB_SQL_COND, TOTAL_MS_SQL_COND };

export function shouldTrackMetrics(log: Pick<RequestLog, "method" | "path">): boolean {
  return isTokenUsageRequestPath(log.method, log.path);
}

/** SQLite: INSERT metrics row at pending (dimensions + model, tokens null). */
export function buildMetricsPendingInsertSql(log: RequestLog): {
  sql: string;
  params: (string | number | null)[];
} {
  return {
    sql: `INSERT INTO ${METRICS_TABLE} (
      timestamp, provider_id, provider_name, model, client_id,
      input_tokens, output_tokens, cache_tokens, ttfb, duration,
      queue_wait_ms, upstream_ttfb_ms, gen_ms, total_ms,
      success, status_code, api_key_id
    ) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?)`,
    params: [
      log.timestamp,
      log.providerId,
      log.providerName,
      log.model ?? null,
      log.clientId ?? null,
      log.apiKeyId ?? null,
    ],
  };
}

/** SQLite: INSERT completed metrics row (insertLog / writeBatch). */
export function buildMetricsCompletedInsertSql(log: RequestLog): {
  sql: string;
  params: (string | number | null)[];
} {
  return {
    sql: `INSERT INTO ${METRICS_TABLE} (
      timestamp, provider_id, provider_name, model, client_id,
      input_tokens, output_tokens, cache_tokens, ttfb, duration,
      queue_wait_ms, upstream_ttfb_ms, gen_ms, total_ms,
      success, status_code, api_key_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(client_id) DO UPDATE SET
      input_tokens=excluded.input_tokens,
      output_tokens=excluded.output_tokens,
      cache_tokens=excluded.cache_tokens,
      ttfb=excluded.ttfb,
      duration=excluded.duration,
      queue_wait_ms=excluded.queue_wait_ms,
      upstream_ttfb_ms=excluded.upstream_ttfb_ms,
      gen_ms=excluded.gen_ms,
      total_ms=excluded.total_ms,
      success=excluded.success,
      status_code=excluded.status_code,
      api_key_id=COALESCE(excluded.api_key_id, api_key_id)`,
    params: [
      log.timestamp,
      log.providerId,
      log.providerName,
      log.model ?? null,
      log.clientId ?? null,
      log.inputTokens ?? null,
      log.outputTokens ?? null,
      log.cacheTokens ?? null,
      log.ttfb ?? null,
      log.duration,
      log.queueWaitMs ?? null,
      log.upstreamTtfbMs ?? null,
      log.genMs ?? null,
      log.totalMs ?? null,
      log.success ? 1 : 0,
      log.statusCode ?? null,
      log.apiKeyId ?? null,
    ],
  };
}

export const SQLITE_UPDATE_METRICS_COMPLETED = `UPDATE ${METRICS_TABLE}
  SET input_tokens = ?,
      output_tokens = ?,
      cache_tokens = ?,
      ttfb = ?,
      duration = ?,
      queue_wait_ms = ?,
      upstream_ttfb_ms = ?,
      gen_ms = ?,
      total_ms = ?,
      success = ?,
      status_code = ?
  WHERE client_id = ?`;

export const SQLITE_UPDATE_METRICS_STATUS = `UPDATE ${METRICS_TABLE}
  SET duration = ?,
      success = ?,
      status_code = ?
  WHERE client_id = ?`;

/** Postgres placeholders for completed metrics update. */
export const POSTGRES_UPDATE_METRICS_COMPLETED = `UPDATE ${METRICS_TABLE}
  SET input_tokens = $1,
      output_tokens = $2,
      cache_tokens = $3,
      ttfb = $4,
      duration = $5,
      queue_wait_ms = $6,
      upstream_ttfb_ms = $7,
      gen_ms = $8,
      total_ms = $9,
      success = $10,
      status_code = $11
  WHERE client_id = $12`;

export const POSTGRES_UPDATE_METRICS_STATUS = `UPDATE ${METRICS_TABLE}
  SET duration = $1,
      success = $2,
      status_code = $3
  WHERE client_id = $4`;

/** A single sort per measure, with the same lower-rank definition used by the original SQLite stats. */
export function sqliteLatencySql(where: string): string {
  return ["total_ms", "upstream_ttfb_ms"]
    .map((column, i) => {
      const percentiles = i === 0 ? [50, 90, 95, 99] : [50, 95, 99];
      return `SELECT ${percentiles.map(p => `MAX(CASE WHEN rn=1+CAST((n-1)*${p}/100 AS INTEGER) THEN ms END) AS p${p}${i === 0 ? "Duration" : "Ttfb"}`).join(",")} FROM (
      SELECT ${column} AS ms, ROW_NUMBER() OVER (ORDER BY ${column}) AS rn, COUNT(*) OVER () AS n
      FROM ${METRICS_TABLE} WHERE ${where} AND ${column}>0
    )`;
    })
    .map(sql => `(${sql})`)
    .join(" CROSS JOIN ");
}
export function latencyFields(row: Record<string, unknown>) {
  const ms = (v: unknown) => Math.round(Number(v) || 0);
  return {
    p50Duration: ms(row.p50Duration),
    p90Duration: ms(row.p90Duration),
    p95Duration: ms(row.p95Duration),
    p99Duration: ms(row.p99Duration),
    p50Ttfb: ms(row.p50Ttfb),
    p95Ttfb: ms(row.p95Ttfb),
    p99Ttfb: ms(row.p99Ttfb),
  };
}

/** Don't filter failures from health data just because the request had no tokens. */
export function providerHealth(rows: Record<string, unknown>[]) {
  return Object.fromEntries(
    rows.map(row => [
      String(row.provider_id),
      {
        completed: Number(row.completed) || 0,
        succeeded: Number(row.succeeded) || 0,
        lastUsed: Number(row.last_used) || 0,
        avgTtfb: Math.round(Number(row.avg_ttfb) || 0),
        rateLimited: Number(row.rate_limited) || 0,
        serverErrors: Number(row.server_errors) || 0,
      },
    ])
  );
}
export const healthColumns = `COUNT(success) AS completed, SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) AS succeeded,
 MAX(timestamp) AS last_used, AVG(CASE WHEN upstream_ttfb_ms > 0 THEN upstream_ttfb_ms END) AS avg_ttfb,
 SUM(CASE WHEN status_code=429 THEN 1 ELSE 0 END) AS rate_limited,
 SUM(CASE WHEN status_code>=500 THEN 1 ELSE 0 END) AS server_errors`;
