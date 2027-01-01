/**
 * PostgreSQL Driver
 * Pure Node.js implementation using node-postgres (pg)
 * Implements DatabaseDriver interface with business-level methods.
 */

import { Pool, PoolClient } from "pg";
import type { RetentionReport, StorageSummary } from "../../../shared/logStorage";
import { Logger } from "../../../utils/logger";
import {
  TABLE,
  METRICS_TABLE,
  ALIAS_REGISTRY_TABLE,
  POSTGRES_UPSERT_ALIAS_REGISTRY,
} from "../../schema";
import { runPostgresMigrations } from "../../migration";
import {
  healthColumns,
  providerHealth,
  latencyFields,
  shouldTrackMetrics,
  POSTGRES_UPDATE_METRICS_COMPLETED,
  POSTGRES_UPDATE_METRICS_STATUS,
  STREAM_GEN_SQL_COND,
  UPSTREAM_TTFB_SQL_COND,
  TOTAL_MS_SQL_COND,
} from "../../metrics-sql";
import { POSTGRES_UPDATE_LOG_COMPLETED } from "../../logs-sql";
import {
  type DatabaseDriver,
  type PostgresDriverConfig,
  type RequestLog,
  type LogFilter,
  type LogQueryResult,
  type DatabaseStats,
  type LogResponseTiming,
  type ProviderStatRow,
  type ProviderDetailStats,
  type ApiKeyUsageRow,
  type ApiKeyDetailStats,
  type RequestStatus,
  type StatsQuery,
  type DatabaseInitializeOptions,
  type ModelAliasRecord,
  type ModelAliasUpsert,
  type LogRetentionPolicy,
  DEFAULT_LOG_RETENTION,
  UNKNOWN_MODEL_LABEL,
} from "../../types";
import {
  retentionCutoffMs,
  utf8StringToBlob,
  dbRowToLog,
  dbRowToLogWithoutBody,
  filterProviderBreakdownByTokenUsage,
  emptyProviderDetailStats,
  emptyApiKeyDetailStats,
  mapProviderModelStatRow,
  mapProviderDailyStatRow,
  cacheHitRatePercent,
} from "../../shared-utils";
import { mapAliasRegistryRow } from "../../model-alias-registry";

/**
 * PostgreSQL driver implementation
 */
export class PostgresDriver implements DatabaseDriver {
  private pool: Pool | null = null;
  private readonly config: PostgresDriverConfig;
  private readonly log = Logger.getInstance();
  private isInitialized = false;
  private _logsEnabled = false;

  constructor(config: PostgresDriverConfig) {
    this.config = config;
  }

  /**
   * Initialize the database
   */
  async initialize(options?: DatabaseInitializeOptions): Promise<void> {
    if (this.pool) {
      return;
    }

    this.log.info(
      `[PostgresDriver] Connecting to ${this.config.host}:${this.config.port}/${this.config.database}`
    );

    this.pool = new Pool({
      host: this.config.host,
      port: this.config.port,
      database: this.config.database,
      user: this.config.user,
      password: this.config.password,
      ssl: this.config.ssl ? { rejectUnauthorized: false } : false,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });

    const client = await this.pool.connect();
    client.release();

    const choice = options?.migrationChoice ?? "migrate";
    this.log.info("[PostgresDriver] Running database migrations...");
    await runPostgresMigrations({
      query: (sql, params) => this.pool!.query(sql, params),
      migrationChoice: choice,
      dbLabel: `${this.config.host}:${this.config.port}/${this.config.database}`,
    });
    this.isInitialized = true;
    this._logsEnabled = options?.logsEnabled ?? false;

    this.log.info("[PostgresDriver] Connected successfully");
  }

  /**
   * Close the connection pool
   */
  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
      this.isInitialized = false;
      this.log.info("[PostgresDriver] Connection closed");
    }
  }

  /**
   * Insert a log entry (immediate insert for PostgreSQL)
   */
  insertLog(log: RequestLog): void {
    if (!this.isEnabled) {
      return;
    }

    this.insertLogAsync(log).catch(err => {
      this.log.error("[PostgresDriver] Failed to insert log:", err);
    });
  }

  private async insertLogAsync(log: RequestLog): Promise<void> {
    if (!this.pool) {
      return;
    }

    if (this._logsEnabled) {
      await this.pool.query(
        `INSERT INTO ${TABLE} (
        timestamp, provider_id, provider_name, method, path, target_url,
        request_body, response_body, original_request_body, original_response_body,
        status_code, duration, success, error_message, client_id, status, route_type,
        service_handler, service_meta,
        input_tokens, output_tokens, cache_tokens, ttfb,
        request_headers, response_headers
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)`,
        [
          log.timestamp,
          log.providerId,
          log.providerName,
          log.method,
          log.path,
          log.targetUrl ?? null,
          utf8StringToBlob(log.requestBody),
          utf8StringToBlob(log.responseBody),
          utf8StringToBlob(log.originalRequestBody),
          utf8StringToBlob(log.originalResponseBody),
          log.statusCode ?? null,
          log.duration,
          log.success ? 1 : 0,
          utf8StringToBlob(log.errorMessage),
          log.clientId ?? null,
          "completed",
          log.routeType ?? null,
          log.serviceHandler ?? null,
          log.serviceMeta ?? null,
          log.inputTokens ?? null,
          log.outputTokens ?? null,
          log.cacheTokens ?? null,
          log.ttfb ?? null,
          log.requestHeaders ?? null,
          null,
        ]
      );
    }
    if (shouldTrackMetrics(log)) {
      await this.insertMetricsCompleted(log);
    }
  }

  private async insertMetricsPending(log: RequestLog): Promise<void> {
    if (!this.pool) {
      return;
    }
    await this.pool.query(
      `INSERT INTO ${METRICS_TABLE} (
        timestamp, provider_id, provider_name, model, client_id,
        input_tokens, output_tokens, cache_tokens, ttfb, duration, success, status_code, api_key_id
      ) VALUES ($1, $2, $3, $4, $5, NULL, NULL, NULL, NULL, NULL, NULL, NULL, $6)`,
      [
        log.timestamp,
        log.providerId,
        log.providerName,
        log.model ?? null,
        log.clientId ?? null,
        log.apiKeyId ?? null,
      ]
    );
  }

  private async insertMetricsCompleted(
    log: RequestLog,
    connection: Pool | PoolClient | null = this.pool
  ): Promise<void> {
    if (!connection) {
      return;
    }
    await connection.query(
      `INSERT INTO ${METRICS_TABLE} (
        timestamp, provider_id, provider_name, model, client_id,
        input_tokens, output_tokens, cache_tokens, ttfb, duration, success, status_code, api_key_id,
        queue_wait_ms, upstream_ttfb_ms, gen_ms, total_ms
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      ON CONFLICT (client_id) DO UPDATE SET
        input_tokens = EXCLUDED.input_tokens,
        output_tokens = EXCLUDED.output_tokens,
        cache_tokens = EXCLUDED.cache_tokens,
        ttfb = EXCLUDED.ttfb,
        duration = EXCLUDED.duration,
        queue_wait_ms = EXCLUDED.queue_wait_ms,
        upstream_ttfb_ms = EXCLUDED.upstream_ttfb_ms,
        gen_ms = EXCLUDED.gen_ms,
        total_ms = EXCLUDED.total_ms,
        success = EXCLUDED.success,
        status_code = EXCLUDED.status_code,
        api_key_id = COALESCE(EXCLUDED.api_key_id, ${METRICS_TABLE}.api_key_id)`,
      [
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
        log.success ? 1 : 0,
        log.statusCode ?? null,
        log.apiKeyId ?? null,
        log.queueWaitMs ?? null,
        log.upstreamTtfbMs ?? null,
        log.genMs ?? null,
        log.totalMs ?? null,
      ]
    );
  }

  /**
   * Insert a log entry with "pending" status
   */
  insertLogPending(log: RequestLog): void {
    if (!this.isEnabled) {
      return;
    }

    this.insertLogPendingAsync(log).catch(err => {
      this.log.error("[PostgresDriver] Failed to insert pending log:", err);
    });
  }

  private async insertLogPendingAsync(log: RequestLog): Promise<void> {
    if (!this.pool) {
      return;
    }

    if (this._logsEnabled) {
      await this.pool.query(
        `INSERT INTO ${TABLE} (
        timestamp, provider_id, provider_name, method, path, target_url,
        request_body, response_body, original_request_body, original_response_body,
        status_code, duration, success, error_message, client_id, status, route_type,
        service_handler, service_meta,
        request_headers, response_headers
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
        [
          log.timestamp,
          log.providerId,
          log.providerName,
          log.method,
          log.path,
          log.targetUrl ?? null,
          utf8StringToBlob(log.requestBody),
          utf8StringToBlob(log.responseBody),
          utf8StringToBlob(log.originalRequestBody),
          utf8StringToBlob(log.originalResponseBody),
          log.statusCode ?? null,
          log.duration,
          log.success ? 1 : 0,
          utf8StringToBlob(log.errorMessage),
          log.clientId ?? null,
          "pending",
          log.routeType ?? null,
          log.serviceHandler ?? null,
          log.serviceMeta ?? null,
          log.requestHeaders ?? null,
          null,
        ]
      );
    }
    if (shouldTrackMetrics(log)) {
      await this.insertMetricsPending(log);
    }
  }

  /**
   * Update a log entry by clientId
   */
  updateLogCompleted(
    clientId: string,
    statusCode: number,
    responseBody: string | undefined,
    duration: number,
    success: boolean,
    errorMessage: string | undefined,
    originalResponseBody?: string,
    inputTokens?: number,
    outputTokens?: number,
    cacheTokens?: number,
    ttfb?: number,
    responseHeadersMasked?: string,
    timing?: LogResponseTiming
  ): void {
    if (!this.isEnabled) {
      return;
    }

    Promise.all([
      ...(this._logsEnabled
        ? [
            this.pool!.query(POSTGRES_UPDATE_LOG_COMPLETED, [
              statusCode,
              utf8StringToBlob(responseBody),
              utf8StringToBlob(originalResponseBody),
              duration,
              success ? 1 : 0,
              utf8StringToBlob(errorMessage),
              responseHeadersMasked ?? null,
              inputTokens ?? null,
              outputTokens ?? null,
              cacheTokens ?? null,
              ttfb ?? null,
              timing?.queueWaitMs ?? null,
              timing?.upstreamTtfbMs ?? null,
              timing?.genMs ?? null,
              timing?.totalMs ?? null,
              clientId,
            ]),
          ]
        : []),
      this.pool!.query(POSTGRES_UPDATE_METRICS_COMPLETED, [
        inputTokens ?? null,
        outputTokens ?? null,
        cacheTokens ?? null,
        ttfb ?? null,
        duration,
        timing?.queueWaitMs ?? null,
        timing?.upstreamTtfbMs ?? null,
        timing?.genMs ?? null,
        timing?.totalMs ?? null,
        success ? 1 : 0,
        statusCode,
        clientId,
      ]),
    ]).catch(err => {
      this.log.error("[PostgresDriver] Failed to update log:", err);
    });
  }

  /**
   * Update a log entry by clientId with custom status
   */
  updateLogStatus(
    clientId: string,
    status: RequestStatus,
    statusCode: number,
    duration: number,
    errorMessage: string | undefined
  ): void {
    if (!this.pool) {
      return;
    }

    Promise.all([
      ...(this._logsEnabled
        ? [
            this.pool.query(
              `UPDATE ${TABLE}
         SET status_code = $1,
             duration = $2,
             success = $3,
             error_message = $4,
             status = $5
         WHERE client_id = $6`,
              [statusCode, duration, 0, utf8StringToBlob(errorMessage), status, clientId]
            ),
          ]
        : []),
      this.pool.query(POSTGRES_UPDATE_METRICS_STATUS, [duration, 0, statusCode, clientId]),
    ]).catch(err => {
      this.log.error("[PostgresDriver] Failed to update log status:", err);
    });
  }

  /**
   * Batch insert logs
   */
  async writeBatch(logs: RequestLog[]): Promise<void> {
    if (!this.pool || logs.length === 0) {
      return;
    }

    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");

      for (const log of logs) {
        if (this._logsEnabled) {
          await client.query(
            `INSERT INTO ${TABLE} (
            timestamp, provider_id, provider_name, method, path, target_url,
            request_body, response_body, original_request_body, original_response_body,
            status_code, duration, success, error_message, client_id, status, route_type,
            service_handler, service_meta,
            input_tokens, output_tokens, cache_tokens, ttfb,
            request_headers, response_headers
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)`,
            [
              log.timestamp,
              log.providerId,
              log.providerName,
              log.method,
              log.path,
              log.targetUrl ?? null,
              utf8StringToBlob(log.requestBody),
              utf8StringToBlob(log.responseBody),
              utf8StringToBlob(log.originalRequestBody),
              utf8StringToBlob(log.originalResponseBody),
              log.statusCode ?? null,
              log.duration,
              log.success ? 1 : 0,
              utf8StringToBlob(log.errorMessage),
              log.clientId ?? null,
              "completed",
              log.routeType ?? null,
              log.serviceHandler ?? null,
              log.serviceMeta ?? null,
              log.inputTokens ?? null,
              log.outputTokens ?? null,
              log.cacheTokens ?? null,
              log.ttfb ?? null,
              log.requestHeaders ?? null,
              null,
            ]
          );
        }
        if (shouldTrackMetrics(log)) {
          await this.insertMetricsCompleted(log, client);
        }
      }

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Query logs with filter
   */
  async queryLogs(filter: LogFilter = {}): Promise<LogQueryResult> {
    if (!this.pool) {
      return { logs: [], total: 0 };
    }

    const conditions: string[] = [];
    const params: (string | number | boolean | null)[] = [];
    let paramIndex = 1;

    if (filter.providerId) {
      conditions.push(`v.provider_id = $${paramIndex++}`);
      params.push(filter.providerId);
    }

    if (filter.method) {
      conditions.push(`v.method = $${paramIndex++}`);
      params.push(filter.method);
    }

    if (filter.pathPattern) {
      conditions.push(`v.path LIKE $${paramIndex++}`);
      params.push(`%${filter.pathPattern}%`);
    }

    if (filter.minDuration !== undefined) {
      conditions.push(`v.duration >= $${paramIndex++}`);
      params.push(filter.minDuration);
    }

    if (filter.maxDuration !== undefined) {
      conditions.push(`v.duration <= $${paramIndex++}`);
      params.push(filter.maxDuration);
    }

    if (filter.hasError !== undefined) {
      conditions.push(`v.success = $${paramIndex++}`);
      params.push(filter.hasError ? 0 : 1);
    }

    if (filter.startTime !== undefined) {
      conditions.push(`v.timestamp >= $${paramIndex++}`);
      params.push(filter.startTime);
    }

    if (filter.endTime !== undefined) {
      conditions.push(`v.timestamp <= $${paramIndex++}`);
      params.push(filter.endTime);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countResult = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*) as count FROM ${TABLE} v ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0]?.count ?? "0", 10) || 0;

    const limit = filter.limit || 100;
    const offset = filter.offset || 0;

    const rowsResult = await this.pool.query(
      `SELECT v.id, v.timestamp, v.provider_id, v.provider_name, v.method, v.path,
              v.status_code, v.duration, v.success, v.error_message, v.client_id,
              v.status, v.route_type, v.service_handler, v.service_meta,
              v.input_tokens, v.output_tokens, v.cache_tokens, v.ttfb,
              v.queue_wait_ms, v.upstream_ttfb_ms, v.gen_ms, v.total_ms,
              m.model as metrics_model
       FROM ${TABLE} v
       LEFT JOIN ${METRICS_TABLE} m ON m.client_id = v.client_id
       ${whereClause} ORDER BY v.timestamp DESC, v.id DESC LIMIT $${paramIndex++} OFFSET $${paramIndex}`,
      [...params, limit, offset]
    );

    const logs = rowsResult.rows.map(dbRowToLogWithoutBody);

    return { logs, total };
  }

  /**
   * Get a single log by ID
   */
  async getLogById(id: number): Promise<RequestLog | null> {
    if (!this.pool) {
      return null;
    }

    const result = await this.pool.query(
      `SELECT v.id, v.timestamp, v.provider_id, v.provider_name, v.method, v.path, v.target_url,
              v.request_body, v.response_body, v.original_request_body, v.original_response_body,
              v.request_headers, v.response_headers,
              v.status_code, v.duration, v.success, v.error_message, v.client_id, v.status, v.route_type,
              v.service_handler, v.service_meta,
              v.input_tokens, v.output_tokens, v.cache_tokens, v.ttfb,
              v.queue_wait_ms, v.upstream_ttfb_ms, v.gen_ms, v.total_ms,
              m.model as metrics_model
       FROM ${TABLE} v
       LEFT JOIN ${METRICS_TABLE} m ON m.client_id = v.client_id
       WHERE v.id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return null;
    }

    return dbRowToLog(result.rows[0] as Record<string, unknown>);
  }

  /**
   * Delete logs by IDs
   */
  async deleteLogs(ids: number[]): Promise<void> {
    if (!this.pool || ids.length === 0) {
      return;
    }

    const placeholders = ids.map((_, i) => `$${i + 1}`).join(",");
    await this.pool.query(`DELETE FROM ${TABLE} WHERE id IN (${placeholders})`, ids);
  }

  /**
   * Clear all logs
   */
  async clearAllLogs(): Promise<void> {
    if (!this.pool) {
      return;
    }
    await this.pool.query(`DELETE FROM ${TABLE}`);
  }

  async clearAllMetrics(): Promise<void> {
    if (!this.pool) {
      return;
    }
    await this.pool.query(`DELETE FROM ${METRICS_TABLE}`);
    await this.pool.query(`DELETE FROM ${ALIAS_REGISTRY_TABLE}`);
  }

  async upsertModelAliases(rows: ModelAliasUpsert[]): Promise<void> {
    if (!this.pool || rows.length === 0) {
      return;
    }
    for (const row of rows) {
      await this.pool.query(POSTGRES_UPSERT_ALIAS_REGISTRY, [
        row.providerId,
        row.alias,
        row.upstreamModelId,
        row.protocol ?? null,
        row.displayName ?? null,
        row.firstSeen,
        row.lastSeen,
      ]);
    }
  }

  async listModelAliases(): Promise<ModelAliasRecord[]> {
    if (!this.pool) {
      return [];
    }
    const result = await this.pool.query(
      `SELECT provider_id, alias, upstream_model_id, protocol, display_name, first_seen, last_seen
       FROM ${ALIAS_REGISTRY_TABLE}`
    );
    return (result.rows as Record<string, unknown>[]).map(mapAliasRegistryRow);
  }

  /**
   * Apply age and row-count retention; `maxSizeMB` is SQLite-only and autovacuum reclaims space.
   */
  async storageSummary(): Promise<StorageSummary> {
    if (!this.pool) {
      throw new Error("Database unavailable");
    }
    const { rows } = await this.pool.query(
      `SELECT COUNT(*) AS count, MIN(timestamp) AS oldest FROM ${TABLE}`
    );
    const row = rows[0] as { count: string; oldest: string | null };
    return { count: Number(row.count), oldest: row.oldest === null ? null : Number(row.oldest) };
  }

  async cleanOldLogs(
    policy: LogRetentionPolicy = DEFAULT_LOG_RETENTION
  ): Promise<RetentionReport | void> {
    if (!this.pool) {
      return;
    }

    const report: RetentionReport = {
      deletedByAge: 0,
      deletedByRows: 0,
      deletedBySize: 0,
      deletedMetrics: 0,
    };
    const cutoff = retentionCutoffMs(policy.maxAgeDays);
    if (cutoff !== undefined) {
      report.deletedByAge =
        (await this.pool.query(`DELETE FROM ${TABLE} WHERE timestamp < $1`, [cutoff])).rowCount ??
        0;
    }
    const metricsCutoff = retentionCutoffMs(policy.metricsMaxAgeDays ?? policy.maxAgeDays);
    if (metricsCutoff !== undefined) {
      report.deletedMetrics =
        (
          await this.pool.query(`DELETE FROM ${METRICS_TABLE} WHERE timestamp < $1`, [
            metricsCutoff,
          ])
        ).rowCount ?? 0;
    }
    if (policy.maxRows > 0) {
      report.deletedByRows =
        (
          await this.pool.query(
            `DELETE FROM ${TABLE} WHERE (timestamp, id) < (
           SELECT timestamp, id FROM ${TABLE} ORDER BY timestamp DESC, id DESC LIMIT 1 OFFSET $1
         )`,
            [policy.maxRows - 1]
          )
        ).rowCount ?? 0;
    }
    return report;
  }

  /**
   * Get database statistics
   */
  async getStats(query?: StatsQuery): Promise<DatabaseStats> {
    const empty: DatabaseStats = {
      totalLogs: 0,
      successCount: 0,
      errorCount: 0,
      avgDuration: 0,
      byProvider: {},
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCacheTokens: 0,
      cacheHitRate: 0,
      avgTtfb: 0,
      outputTps: 0,
      outputTpsSampleCount: 0,
      avgQueueWaitMs: 0,
      p50Duration: 0,
      p90Duration: 0,
      providerBreakdown: [],
    };

    if (!this.pool) {
      return empty;
    }

    const since = query?.since ?? null;
    const timeFilter = since ? "timestamp >= $1" : "1=1";
    const timeParams = since ? [since] : [];

    // 1. Base stats + tokens + percentiles (single scan with percentile_cont)
    const baseResult = await this.pool.query(
      `SELECT COUNT(*) as "totalLogs",
              SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) as "successCount",
              SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) as "errorCount",
              AVG(duration) as "avgDuration",
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens",
              AVG(upstream_ttfb_ms) FILTER (WHERE ${UPSTREAM_TTFB_SQL_COND}) as "avgTtfb",
              AVG(queue_wait_ms) FILTER (WHERE queue_wait_ms IS NOT NULL) as "avgQueueWaitMs",
              percentile_cont(0.5) WITHIN GROUP (ORDER BY total_ms)
                FILTER (WHERE ${TOTAL_MS_SQL_COND}) as "p50Duration",
              percentile_cont(0.9) WITHIN GROUP (ORDER BY total_ms)
                FILTER (WHERE ${TOTAL_MS_SQL_COND}) as "p90Duration",
              percentile_cont(0.95) WITHIN GROUP (ORDER BY total_ms) FILTER (WHERE total_ms>0) as "p95Duration",
              percentile_cont(0.99) WITHIN GROUP (ORDER BY total_ms) FILTER (WHERE total_ms>0) as "p99Duration",
              percentile_cont(0.5) WITHIN GROUP (ORDER BY upstream_ttfb_ms) FILTER (WHERE upstream_ttfb_ms>0) as "p50Ttfb",
              percentile_cont(0.95) WITHIN GROUP (ORDER BY upstream_ttfb_ms) FILTER (WHERE upstream_ttfb_ms>0) as "p95Ttfb",
              percentile_cont(0.99) WITHIN GROUP (ORDER BY upstream_ttfb_ms) FILTER (WHERE upstream_ttfb_ms>0) as "p99Ttfb"
       FROM ${METRICS_TABLE}
       WHERE ${timeFilter}`,
      timeParams
    );
    const base = (baseResult.rows[0] as Record<string, string | number | null> | undefined) ?? {};
    const num = (v: string | number | null | undefined): number =>
      parseInt(String(v ?? "0"), 10) || 0;
    const fnum = (v: string | number | null | undefined): number =>
      parseFloat(String(v ?? "0")) || 0;
    const totalInput = num(base.totalInputTokens);
    const totalOutput = num(base.totalOutputTokens);
    const totalCache = num(base.totalCacheTokens);
    const totalLogs = num(base.totalLogs);

    // 2. Filtered TPS
    const tpsResult = await this.pool.query(
      `SELECT COALESCE(SUM(output_tokens), 0) as "filteredTokens",
              COALESCE(SUM(gen_ms), 0) as "filteredGenTime",
              COUNT(*) as "filteredCount"
       FROM ${METRICS_TABLE}
       WHERE ${timeFilter}
         AND ${STREAM_GEN_SQL_COND}
         AND output_tokens IS NOT NULL
         AND output_tokens > 0`,
      timeParams
    );
    const tps = (tpsResult.rows[0] as Record<string, string | number | null> | undefined) ?? {};
    const filteredTokens = num(tps.filteredTokens);
    const filteredGenTime = num(tps.filteredGenTime);
    const filteredCount = num(tps.filteredCount);
    const outputTps = filteredGenTime > 0 ? (filteredTokens / filteredGenTime) * 1000 : 0;

    // 3. Provider breakdown
    const providerResult = await this.pool.query(
      `SELECT provider_id, MAX(provider_name) as provider_name, COUNT(*) as count, ${healthColumns},
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens"
       FROM ${METRICS_TABLE}
       WHERE ${timeFilter}
       GROUP BY provider_id`,
      timeParams
    );

    const byProvider: Record<string, number> = {};
    const providerBreakdown: ProviderStatRow[] = [];
    for (const raw of providerResult.rows) {
      const row = raw as Record<string, string | number | null>;
      const pid = String(row.provider_id);
      const count = num(row.count);
      byProvider[pid] = count;
      const inputTokens = num(row.totalInputTokens);
      const cacheTokens = num(row.totalCacheTokens);
      providerBreakdown.push({
        providerId: pid,
        providerName: String(row.provider_name ?? pid),
        count,
        totalInputTokens: inputTokens,
        totalOutputTokens: num(row.totalOutputTokens),
        totalCacheTokens: cacheTokens,
        cacheHitRate: inputTokens > 0 ? Math.round((cacheTokens / inputTokens) * 100) : 0,
      });
    }

    return {
      totalLogs,
      successCount: num(base.successCount),
      errorCount: num(base.errorCount),
      avgDuration: Math.round(fnum(base.avgDuration)),
      byProvider,
      totalInputTokens: totalInput,
      totalOutputTokens: totalOutput,
      totalCacheTokens: totalCache,
      cacheHitRate: totalInput > 0 ? Math.round((totalCache / totalInput) * 100) : 0,
      avgTtfb: Math.round(fnum(base.avgTtfb)),
      outputTps: Math.round(outputTps * 10) / 10,
      outputTpsSampleCount: filteredCount,
      avgQueueWaitMs: Math.round(fnum(base.avgQueueWaitMs)),
      ...latencyFields(base),
      health: providerHealth(providerResult.rows as Record<string, unknown>[]),
      providerBreakdown: filterProviderBreakdownByTokenUsage(providerBreakdown),
    };
  }

  async getProviderStats(providerId: string, query?: StatsQuery): Promise<ProviderDetailStats> {
    if (!this.pool) {
      return emptyProviderDetailStats(providerId);
    }

    const since = query?.since ?? null;
    const timeFilter = since ? "timestamp >= $3" : "1=1";
    const timeParams = since ? [since] : [];
    const num = (v: string | number | null | undefined): number =>
      parseInt(String(v ?? "0"), 10) || 0;
    const fnum = (v: string | number | null | undefined): number =>
      parseFloat(String(v ?? "0")) || 0;

    const baseResult = await this.pool.query(
      `SELECT COUNT(*) as count,
              COALESCE(MAX(provider_name), $1) as "providerName",
              SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) as "successCount",
              SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) as "errorCount",
              AVG(duration) as "avgDuration",
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens"
       FROM ${METRICS_TABLE}
       WHERE provider_id = $2 AND ${timeFilter}`,
      [providerId, providerId, ...timeParams]
    );
    const base = (baseResult.rows[0] as Record<string, string | number | null> | undefined) ?? {};
    const count = num(base.count);
    const providerName = String(base.providerName ?? providerId).trim() || providerId;
    if (count === 0) {
      return emptyProviderDetailStats(providerId, providerName);
    }

    const totalInput = num(base.totalInputTokens);
    const totalCache = num(base.totalCacheTokens);

    const modelTimeFilter = since ? "timestamp >= $3" : "1=1";
    const modelResult = await this.pool.query(
      `SELECT COALESCE(NULLIF(TRIM(model), ''), $1) as model,
              COUNT(*) as count,
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens"
       FROM ${METRICS_TABLE}
       WHERE provider_id = $2 AND ${modelTimeFilter}
       GROUP BY COALESCE(NULLIF(TRIM(model), ''), $1)
       ORDER BY count DESC`,
      [UNKNOWN_MODEL_LABEL, providerId, ...timeParams]
    );

    const dailyTimeFilter = since ? "timestamp >= $2" : "1=1";
    const dailyResult = await this.pool.query(
      `SELECT to_char(to_timestamp(timestamp / 1000.0) AT TIME ZONE 'UTC', 'YYYY-MM-DD') as day,
              COUNT(*) as count,
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens"
       FROM ${METRICS_TABLE}
       WHERE provider_id = $1 AND ${dailyTimeFilter}
       GROUP BY day
       ORDER BY day ASC`,
      [providerId, ...timeParams]
    );

    return {
      providerId,
      providerName,
      count,
      successCount: num(base.successCount),
      errorCount: num(base.errorCount),
      avgDuration: Math.round(fnum(base.avgDuration)),
      totalInputTokens: totalInput,
      totalOutputTokens: num(base.totalOutputTokens),
      totalCacheTokens: totalCache,
      cacheHitRate: cacheHitRatePercent(totalInput, totalCache),
      modelBreakdown: modelResult.rows.map(raw => {
        const row = raw as Record<string, string | number | null>;
        return mapProviderModelStatRow({
          model: String(row.model ?? UNKNOWN_MODEL_LABEL),
          count: num(row.count),
          totalInputTokens: num(row.totalInputTokens),
          totalOutputTokens: num(row.totalOutputTokens),
          totalCacheTokens: num(row.totalCacheTokens),
        });
      }),
      dailyBreakdown: dailyResult.rows.map(raw => {
        const row = raw as Record<string, string | number | null>;
        return mapProviderDailyStatRow({
          day: String(row.day),
          count: num(row.count),
          totalInputTokens: num(row.totalInputTokens),
          totalOutputTokens: num(row.totalOutputTokens),
          totalCacheTokens: num(row.totalCacheTokens),
        });
      }),
    };
  }

  async getApiKeyUsage(query?: StatsQuery): Promise<ApiKeyUsageRow[]> {
    if (!this.pool) {
      return [];
    }
    const since = query?.since ?? null;
    const timeFilter = since ? "timestamp >= $1" : "1=1";
    const timeParams = since ? [since] : [];
    const num = (v: string | number | null | undefined): number =>
      parseInt(String(v ?? "0"), 10) || 0;
    const result = await this.pool.query(
      `SELECT api_key_id as "apiKeyId",
              COUNT(*) as count,
              SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) as "successCount",
              SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) as "errorCount",
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens",
              MAX(timestamp) as "lastUsed"
       FROM ${METRICS_TABLE}
       WHERE api_key_id IS NOT NULL AND api_key_id != '' AND ${timeFilter}
       GROUP BY api_key_id
       ORDER BY "lastUsed" DESC`,
      timeParams
    );
    return result.rows.map(raw => {
      const r = raw as Record<string, string | number | null>;
      const totalInput = num(r.totalInputTokens);
      const totalCache = num(r.totalCacheTokens);
      return {
        apiKeyId: String(r.apiKeyId),
        count: num(r.count),
        successCount: num(r.successCount),
        errorCount: num(r.errorCount),
        totalInputTokens: totalInput,
        totalOutputTokens: num(r.totalOutputTokens),
        totalCacheTokens: totalCache,
        cacheHitRate: cacheHitRatePercent(totalInput, totalCache),
        lastUsed: r.lastUsed === null || r.lastUsed === undefined ? null : num(r.lastUsed),
      };
    });
  }

  async getApiKeyStats(apiKeyId: string, query?: StatsQuery): Promise<ApiKeyDetailStats> {
    if (!this.pool) {
      return emptyApiKeyDetailStats(apiKeyId);
    }
    const since = query?.since ?? null;
    const timeFilter = since ? "timestamp >= $2" : "1=1";
    const timeParams = since ? [since] : [];
    const num = (v: string | number | null | undefined): number =>
      parseInt(String(v ?? "0"), 10) || 0;
    const fnum = (v: string | number | null | undefined): number =>
      parseFloat(String(v ?? "0")) || 0;
    const baseResult = await this.pool.query(
      `SELECT COUNT(*) as count,
              SUM(CASE WHEN success = 1 THEN 1 ELSE 0 END) as "successCount",
              SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) as "errorCount",
              AVG(duration) as "avgDuration",
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens",
              MAX(timestamp) as "lastUsed"
       FROM ${METRICS_TABLE}
       WHERE api_key_id = $1 AND ${timeFilter}`,
      [apiKeyId, ...timeParams]
    );
    const base = (baseResult.rows[0] as Record<string, string | number | null> | undefined) ?? {};
    const count = num(base.count);
    if (count === 0) {
      return emptyApiKeyDetailStats(apiKeyId);
    }
    const totalInput = num(base.totalInputTokens);
    const totalCache = num(base.totalCacheTokens);
    const providerResult = await this.pool.query(
      `SELECT provider_id as "providerId",
              COALESCE(MAX(provider_name), provider_id) as "providerName",
              COUNT(*) as count,
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens"
       FROM ${METRICS_TABLE}
       WHERE api_key_id = $1 AND ${timeFilter}
       GROUP BY provider_id
       ORDER BY count DESC`,
      [apiKeyId, ...timeParams]
    );
    const modelTimeFilter = since ? "timestamp >= $3" : "1=1";
    const modelResult = await this.pool.query(
      `SELECT COALESCE(NULLIF(TRIM(model), ''), $1) as model,
              COUNT(*) as count,
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens"
       FROM ${METRICS_TABLE}
       WHERE api_key_id = $2 AND ${modelTimeFilter}
       GROUP BY COALESCE(NULLIF(TRIM(model), ''), $1)
       ORDER BY count DESC`,
      [UNKNOWN_MODEL_LABEL, apiKeyId, ...timeParams]
    );
    const dailyResult = await this.pool.query(
      `SELECT to_char(to_timestamp(timestamp / 1000.0) AT TIME ZONE 'UTC', 'YYYY-MM-DD') as day,
              COUNT(*) as count,
              COALESCE(SUM(input_tokens), 0) as "totalInputTokens",
              COALESCE(SUM(output_tokens), 0) as "totalOutputTokens",
              COALESCE(SUM(cache_tokens), 0) as "totalCacheTokens"
       FROM ${METRICS_TABLE}
       WHERE api_key_id = $1 AND ${timeFilter}
       GROUP BY day
       ORDER BY day ASC`,
      [apiKeyId, ...timeParams]
    );
    return {
      apiKeyId,
      count,
      successCount: num(base.successCount),
      errorCount: num(base.errorCount),
      avgDuration: Math.round(fnum(base.avgDuration)),
      totalInputTokens: totalInput,
      totalOutputTokens: num(base.totalOutputTokens),
      totalCacheTokens: totalCache,
      cacheHitRate: cacheHitRatePercent(totalInput, totalCache),
      lastUsed: base.lastUsed === null || base.lastUsed === undefined ? null : num(base.lastUsed),
      providerBreakdown: providerResult.rows.map(raw => {
        const r = raw as Record<string, string | number | null>;
        const input = num(r.totalInputTokens);
        const cache = num(r.totalCacheTokens);
        return {
          providerId: String(r.providerId),
          providerName: String(r.providerName || r.providerId),
          count: num(r.count),
          totalInputTokens: input,
          totalOutputTokens: num(r.totalOutputTokens),
          totalCacheTokens: cache,
          cacheHitRate: cacheHitRatePercent(input, cache),
        };
      }),
      modelBreakdown: modelResult.rows.map(raw => {
        const row = raw as Record<string, string | number | null>;
        return mapProviderModelStatRow({
          model: String(row.model ?? UNKNOWN_MODEL_LABEL),
          count: num(row.count),
          totalInputTokens: num(row.totalInputTokens),
          totalOutputTokens: num(row.totalOutputTokens),
          totalCacheTokens: num(row.totalCacheTokens),
        });
      }),
      dailyBreakdown: dailyResult.rows.map(raw => {
        const row = raw as Record<string, string | number | null>;
        return mapProviderDailyStatRow({
          day: String(row.day),
          count: num(row.count),
          totalInputTokens: num(row.totalInputTokens),
          totalOutputTokens: num(row.totalOutputTokens),
          totalCacheTokens: num(row.totalCacheTokens),
        });
      }),
    };
  }

  /**
   * Check if driver is enabled
   */
  get enabled(): boolean {
    return this.isEnabled;
  }

  get logsEnabled(): boolean {
    return this._logsEnabled;
  }

  setLogsEnabled(enabled: boolean): void {
    this._logsEnabled = enabled;
  }

  private get isEnabled(): boolean {
    return this.isInitialized && this.pool !== null;
  }

  /**
   * Force flush (no-op for PostgreSQL as inserts are immediate)
   */
  forceFlush(): void {
    // PostgreSQL inserts are immediate, no queue to flush
  }
}
