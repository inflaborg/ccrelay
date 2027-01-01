import type { RetentionReport, StorageSummary } from "../shared/logStorage";
/**
 * Database driver interface and type definitions
 * Provides abstraction layer for supporting multiple database backends
 */

/**
 * Request status type
 */
export type RequestStatus = "pending" | "completed" | "cancelled" | "timeout";

/**
 * Route type. `service` = handled locally by a registered service interceptor (not upstream proxy).
 */
export type RouteType = "block" | "passthrough" | "router" | "service";

/**
 * Request-log retention (`logging.retention`). Each limit uses 0 for "unlimited".
 * `maxSizeMB` applies to SQLite only (live data pages of the database file).
 */
export interface LogRetentionPolicy {
  maxAgeDays: number;
  metricsMaxAgeDays?: number;
  maxRows: number;
  maxSizeMB: number;
}

export const DEFAULT_LOG_RETENTION: Readonly<LogRetentionPolicy> = {
  maxAgeDays: 30,
  maxRows: 10_000,
  maxSizeMB: 256,
};

/**
 * Request log entry
 */
export interface RequestLog {
  id?: number;
  timestamp: number;
  providerId: string;
  providerName: string;
  method: string;
  path: string;
  targetUrl?: string;
  requestBody?: string;
  responseBody?: string;
  originalRequestBody?: string;
  originalResponseBody?: string;
  statusCode?: number;
  duration: number;
  success: boolean;
  errorMessage?: string;
  model?: string;
  mappedModel?: string;
  clientId?: string;
  status?: RequestStatus;
  routeType?: RouteType;
  /** When routeType is service: which interceptor handled the request (e.g. web-search). */
  serviceHandler?: string;
  /** JSON string with handler-specific metadata; NULL when none. */
  serviceMeta?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheTokens?: number;
  ttfb?: number;
  /** Queue wait time (enqueue → worker start), ms. */
  queueWaitMs?: number;
  /** Upstream TTFB (request sent → first byte), ms. */
  upstreamTtfbMs?: number;
  /** Post-header generation time (first byte → end), ms. */
  genMs?: number;
  /** End-to-end time (client receive → end), ms. */
  totalMs?: number;
  /** Masked JSON string of upstream-bound request headers (sensitive values masked). */
  requestHeaders?: string;
  /** Masked JSON string of upstream response headers (sensitive values masked). */
  responseHeaders?: string;
  /** Authenticated ccrelay API key id; omitted for management-token traffic. */
  apiKeyId?: string;
}

/** Per-request phase timings (milliseconds). */
export interface LogResponseTiming {
  queueWaitMs?: number;
  upstreamTtfbMs?: number;
  genMs?: number;
  totalMs?: number;
}

/**
 * Log query filter
 */
export interface LogFilter {
  providerId?: string;
  method?: string;
  pathPattern?: string;
  minDuration?: number;
  maxDuration?: number;
  hasError?: boolean;
  startTime?: number;
  endTime?: number;
  limit?: number;
  offset?: number;
}

/**
 * Log query result
 */
export interface LogQueryResult {
  logs: RequestLog[];
  total: number;
}

/**
 * Stats query input (time range filter)
 */
export interface StatsQuery {
  /** Millisecond epoch lower bound; omit for all time */
  since?: number;
}

/**
 * Per-provider row in dashboard breakdown
 */
export interface ProviderStatRow {
  providerId: string;
  providerName: string;
  count: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
  cacheHitRate: number;
}

/** Sentinel model label when metrics.model is null/empty. */
export const UNKNOWN_MODEL_LABEL = "(unknown)";

/** One provider alias wire id and the upstream model it meant. */
export interface ModelAliasUpsert {
  providerId: string;
  alias: string;
  upstreamModelId: string;
  protocol?: string;
  displayName?: string;
  firstSeen: number;
  lastSeen: number;
}

export type ModelAliasRecord = ModelAliasUpsert;

/**
 * Per-model row in provider detail breakdown
 */
export interface ProviderModelStatRow {
  model: string;
  count: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
  cacheHitRate: number;
}

/**
 * Per-day row in provider detail trend
 */
export interface ProviderDailyStatRow {
  /** Calendar day YYYY-MM-DD (UTC) */
  day: string;
  count: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
}

/**
 * Summary + breakdowns for one provider (dashboard detail dialog)
 */
export interface ProviderDetailStats {
  providerId: string;
  providerName: string;
  count: number;
  successCount: number;
  errorCount: number;
  avgDuration: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
  cacheHitRate: number;
  modelBreakdown: ProviderModelStatRow[];
  dailyBreakdown: ProviderDailyStatRow[];
}

/** Per-key usage summary row. */
export interface ApiKeyUsageRow {
  apiKeyId: string;
  count: number;
  successCount: number;
  errorCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
  cacheHitRate: number;
  lastUsed: number | null;
}

/** Summary + breakdowns for one API key. */
export interface ApiKeyDetailStats {
  apiKeyId: string;
  count: number;
  successCount: number;
  errorCount: number;
  avgDuration: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
  cacheHitRate: number;
  lastUsed: number | null;
  providerBreakdown: ProviderStatRow[];
  modelBreakdown: ProviderModelStatRow[];
  dailyBreakdown: ProviderDailyStatRow[];
}

/**
 * Database statistics
 */
export interface DatabaseStats {
  totalLogs: number;
  successCount: number;
  errorCount: number;
  avgDuration: number;
  byProvider: Record<string, number>;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
  cacheHitRate: number;
  avgTtfb: number;
  outputTps: number;
  outputTpsSampleCount: number;
  /** Average queue wait across rows with queue_wait_ms recorded. */
  avgQueueWaitMs: number;
  p50Duration: number;
  p90Duration: number;
  p95Duration?: number;
  p99Duration?: number;
  p50Ttfb?: number;
  p95Ttfb?: number;
  p99Ttfb?: number;
  health?: Record<
    string,
    {
      completed: number;
      succeeded: number;
      lastUsed: number;
      avgTtfb: number;
      rateLimited: number;
      serverErrors: number;
    }
  >;
  providerBreakdown: ProviderStatRow[];
}

/**
 * Configuration for SQLite driver
 */
export interface SqliteDriverConfig {
  readonly type: "sqlite";
  readonly path: string;
  readonly sqlite3Executable?: string;
  /** Driver selection: "auto" (default) prefers native, falls back to CLI; "native" forces better-sqlite3; "cli" forces sqlite3 CLI. */
  readonly driver?: "auto" | "native" | "cli";
}

/**
 * Configuration for PostgreSQL driver
 */
export interface PostgresDriverConfig {
  readonly type: "postgres";
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  readonly ssl?: boolean;
}

/**
 * Union type for all driver configurations
 */
export type DatabaseDriverConfig = SqliteDriverConfig | PostgresDriverConfig;

/** User choice when legacy request_logs has rows at startup. */
export type LogDbMigrationChoice = "migrate" | "discard";

export interface DatabaseInitializeOptions {
  migrationChoice?: LogDbMigrationChoice;
  /** When false, only request_metrics rows are written (no request body logging). */
  logsEnabled?: boolean;
}

/**
 * Database driver interface - exposes business-level methods
 * Each driver implementation handles its own SQL dialect internally
 */
export interface DatabaseDriver {
  /**
   * Initialize the database (create tables, indexes, run migrations)
   */
  initialize(options?: DatabaseInitializeOptions): Promise<void>;

  /**
   * Close the database connection gracefully
   */
  close(): Promise<void>;

  /**
   * Insert a log entry (fire-and-forget for async write queue)
   */
  insertLog(log: RequestLog): void;

  /**
   * Insert a log entry with "pending" status immediately
   */
  insertLogPending(log: RequestLog): void;

  /**
   * Update a log entry by clientId with response data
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
  ): void;

  /**
   * Update a log entry by clientId with custom status (cancelled, timeout, etc.)
   */
  updateLogStatus(
    clientId: string,
    status: RequestStatus,
    statusCode: number,
    duration: number,
    errorMessage: string | undefined
  ): void;

  /**
   * Batch insert logs
   */
  writeBatch(logs: RequestLog[]): Promise<void>;

  /**
   * Query logs with filter
   */
  queryLogs(filter: LogFilter): Promise<LogQueryResult>;

  /**
   * Get a single log by ID (with full body content)
   */
  getLogById(id: number): Promise<RequestLog | null>;

  /**
   * Delete logs by IDs
   */
  deleteLogs(ids: number[]): Promise<void>;

  /**
   * Clear all request log rows (bodies only; metrics are kept).
   */
  clearAllLogs(): Promise<void>;

  /**
   * Clear all token / performance metrics (dashboard statistics) and the model-alias registry.
   */
  clearAllMetrics(): Promise<void>;

  /**
   * Remember provider alias → upstream model bindings. Existing rows are kept;
   * a repeat of the same triple only extends first_seen / last_seen.
   */
  upsertModelAliases(rows: ModelAliasUpsert[]): Promise<void>;

  /** All persisted alias bindings. */
  listModelAliases(): Promise<ModelAliasRecord[]>;

  /**
   * Get database statistics
   */
  getStats(query?: StatsQuery): Promise<DatabaseStats>;

  /**
   * Get per-provider detail stats (model + daily breakdowns)
   */
  getProviderStats(providerId: string, query?: StatsQuery): Promise<ProviderDetailStats>;

  /** Usage summary for every API key that has metrics rows. */
  getApiKeyUsage(query?: StatsQuery): Promise<ApiKeyUsageRow[]>;

  /** Detail stats for one API key (provider, model, and daily breakdowns). */
  getApiKeyStats(apiKeyId: string, query?: StatsQuery): Promise<ApiKeyDetailStats>;

  /**
   * Background maintenance: apply the retention policy (age / row count / on-disk size)
   * and reclaim space where the backend supports it. Defaults to {@link DEFAULT_LOG_RETENTION}.
   */
  cleanOldLogs(policy?: LogRetentionPolicy): Promise<RetentionReport | void>;
  storageSummary(): Promise<StorageSummary>;

  /**
   * Check if the driver is enabled and ready
   */
  readonly enabled: boolean;

  /**
   * Whether request/response body logging to request_logs_v2 is enabled.
   * Metrics are always written when the driver is enabled.
   */
  readonly logsEnabled: boolean;

  /**
   * Toggle body logging without closing the database connection.
   */
  setLogsEnabled(enabled: boolean): void;

  /**
   * Force flush any pending writes
   */
  forceFlush(): void;
}

/**
 * Type guard for SQLite driver config
 */
export function isSqliteConfig(config: DatabaseDriverConfig): config is SqliteDriverConfig {
  return config.type === "sqlite";
}

/**
 * Type guard for PostgreSQL driver config
 */
export function isPostgresConfig(config: DatabaseDriverConfig): config is PostgresDriverConfig {
  return config.type === "postgres";
}
