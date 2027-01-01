/**
 * Core types for CCRelay
 */

/* eslint-disable @typescript-eslint/naming-convention */
// External API fields use snake_case (media_type, tool_use_id, etc.)

import * as http from "http";
import { z } from "zod";
import type { LogRetentionPolicy } from "../database/types";

export type ProviderMode = "passthrough" | "inject";

/**
 * Protocol the upstream accepts. Clients may connect with any protocol; a request in the
 * upstream protocol is passed through and any other client protocol is converted.
 * - `anthropic`: Anthropic Messages.
 * - `openai`: OpenAI Chat Completions and Responses. Only this type lets a platform rule
 *   move a request between Chat and Responses.
 * - `openai_chat`: OpenAI Chat Completions only.
 * - `openai_responses`: OpenAI Responses only.
 */
export type ProviderType = "anthropic" | "openai" | "openai_chat" | "openai_responses";

export const PROVIDER_TYPES: readonly ProviderType[] = [
  "anthropic",
  "openai",
  "openai_chat",
  "openai_responses",
];

export function isProviderType(value: unknown): value is ProviderType {
  return typeof value === "string" && (PROVIDER_TYPES as readonly string[]).includes(value);
}

/** Inbound client wire format (Anthropic Messages vs OpenAI Chat Completions vs OpenAI Responses API, etc.) */
export type ApiSurface = "anthropic" | "openai" | "openai_responses";

/** Subset of OpenAI Responses request fields echoed back into `response.{...}` shells (synthesized JSON/SSE). */
export interface ResponsesRequestEcho {
  tools: unknown[];
  tool_choice?: unknown;
  parallel_tool_calls?: boolean;
  reasoning?: { effort?: string | null; summary?: string | null };
  text?: { format?: unknown };
  instructions?: string | null;
  metadata?: Record<string, unknown>;
  store?: boolean;
  previous_response_id?: string | null;
  user?: string | null;
  truncation?: string;
  /**
   * Internal alias table for flattened namespace tools (alias → original name + namespace).
   * Not copied into client response shells.
   */
  toolNameAliases?: Record<string, { namespace: string; name: string }>;
}

/**
 * Zod schemas for runtime type validation
 */

// Provider mode enum schema
export const ProviderModeSchema = z.enum(["passthrough", "inject"]);

// Provider type enum schema
export const ProviderTypeSchema = z.enum([
  "anthropic",
  "openai",
  "openai_chat",
  "openai_responses",
]);

/** Chat Completions wire quirks when bridging Anthropic clients to OpenAI-family upstreams */
export const OpenAICompatSchema = z.enum(["default", "azure_openai"]);
export type OpenAICompat = z.infer<typeof OpenAICompatSchema>;

// Model map entry schema (pattern -> model mapping)
export const ModelMapEntrySchema = z.object({
  pattern: z.string(),
  model: z.string(),
});

export type ModelMapEntry = z.infer<typeof ModelMapEntrySchema>;

// Provider configuration schema (from YAML/VSCode settings)
export const ProviderConfigSchema = z.object({
  name: z.string().min(1),
  baseUrl: z.string().url().or(z.string().min(1)).optional(),
  base_url: z.string().url().or(z.string().min(1)).optional(),
  mode: ProviderModeSchema.default("inject"),
  providerType: ProviderTypeSchema.optional(),
  provider_type: ProviderTypeSchema.optional(),
  apiKey: z.string().optional(),
  api_key: z.string().optional(),
  authHeader: z.string().optional(),
  auth_header: z.string().optional(),
  modelMap: z.array(ModelMapEntrySchema).optional(),
  model_map: z.array(ModelMapEntrySchema).optional(),
  vlModelMap: z.array(ModelMapEntrySchema).optional(),
  vl_model_map: z.array(ModelMapEntrySchema).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  enabled: z.boolean().optional(),
  useCustomModelsList: z.boolean().optional(),
  use_custom_models_list: z.boolean().optional(),
  /** Each entry: `realId`, `realId;displayName`, or `realId;displayName;alias` (see Provider `customModelsList`). */
  customModelsList: z.array(z.string()).optional(),
  /** @see customModelsList */
  custom_models_list: z.array(z.string()).optional(),
  openaiCompat: OpenAICompatSchema.optional(),
  openai_compat: OpenAICompatSchema.optional(),
  /**
   * Platform rule choice. A string, not an enum: an unknown YAML value must not
   * fail the whole config file. `parseProvider` treats unknown values as `auto`.
   */
  platformRule: z.string().optional(),
  platform_rule: z.string().optional(),
  /**
   * When true, Chat Completions bodies merge every system/developer message into one
   * and place it first. Omitted means off.
   */
  singleLeadingSystem: z.boolean().optional(),
  single_leading_system: z.boolean().optional(),
  /** When false, `modelMap` / `vlModelMap` are ignored (request remap, list remap, response model). Default: enabled. */
  modelMappingEnabled: z.boolean().optional(),
  model_mapping_enabled: z.boolean().optional(),
});

export type ProviderConfigInput = z.infer<typeof ProviderConfigSchema>;

// Server configuration schema
export const ServerConfigSchema = z.object({
  port: z.number().int().positive().max(65535).default(7575),
  host: z.string().default("127.0.0.1"),
  autoStart: z.boolean().default(true),
  /** Local HTTP API Bearer; auto-written when omitted (see ConfigManager). */
  apiBearerToken: z.string().optional(),
  /** UI language locale; undefined means not yet chosen (triggers language modal). */
  locale: z.enum(["en", "zh", "ja", "ko"]).optional(),
});

export type ServerConfigInput = z.infer<typeof ServerConfigSchema>;

// Block pattern schema with custom response
export const BlockPatternSchema = z.object({
  path: z.string(),
  response: z.string(),
  code: z.number().optional(), // responseCode -> code
});

export type BlockPattern = z.infer<typeof BlockPatternSchema>;

// ── New unified routing schemas ─────────────────────────────────────────────

export const BlockConditionSchema = z
  .object({
    /** If set: rule applies only when current provider ID is in this list (allowlist). */
    providers: z.array(z.string()).optional(),
    /** If set: skip rule when current provider ID is in this list */
    providerNot: z.array(z.string()).optional(),
  })
  .optional();

export const ForwardRuleSchema = z.object({
  path: z.string().min(1),
  provider: z.string().min(1), // "auto" or a provider ID
});

export const BlockRuleSchema = z.object({
  path: z.string().min(1),
  condition: BlockConditionSchema.optional(),
  response: z.string(),
  code: z.number().int().default(200),
});

export type ForwardRule = z.infer<typeof ForwardRuleSchema>;
export type BlockRule = z.infer<typeof BlockRuleSchema>;
export type BlockCondition = z.infer<typeof BlockConditionSchema>;

// ── Routing config schema (supports both legacy and new format) ─────────────

export const RoutingConfigSchema = z.object({
  // Explicit UI lists are authoritative; legacy partial files still receive defaults.
  useExactRules: z.boolean().optional(),
  // New unified format
  forward: z.array(ForwardRuleSchema).optional(),
  block: z.array(BlockRuleSchema).optional(),
  // Legacy (kept for backward compat; ignored when forward exists)
  proxy: z.array(z.string()).optional(),
  passthrough: z.array(z.string()).optional(),
  openaiBlock: z.array(BlockPatternSchema).optional(),
});

export type RoutingConfigInput = z.infer<typeof RoutingConfigSchema>;

// Route-based queue configuration schema (defined before ConcurrencyConfigSchema)
export const RouteQueueConfigSchema = z.object({
  pattern: z.string().min(1), // Regex pattern to match request path
  maxWorkers: z.number().int().positive().default(10),
  maxQueueSize: z.number().int().nonnegative().optional(),
  requestTimeout: z.number().nonnegative().optional(), // Queue wait timeout in seconds (supports fractions)
  name: z.string().optional(), // Optional name for logging
});

export type RouteQueueConfigInput = z.infer<typeof RouteQueueConfigSchema>;

// Retry 429 configuration schema
export const Retry429ConfigSchema = z.object({
  enabled: z.boolean().default(false),
  maxRetries: z.number().int().nonnegative().default(3),
  delayMs: z.number().int().nonnegative().default(1000), // Delay in milliseconds
});

export type Retry429ConfigInput = z.infer<typeof Retry429ConfigSchema>;

// Concurrency configuration schema
export const ConcurrencyConfigSchema = z.object({
  enabled: z.boolean().default(false),
  maxWorkers: z.number().int().positive().default(3),
  maxQueueSize: z.number().int().nonnegative().optional(),
  requestTimeout: z.number().nonnegative().optional(), // Queue wait timeout in seconds (supports fractions)
  /** Upstream idle timeout in seconds (no bytes received); 0 disables. Applies with or without the queue. */
  upstreamTimeout: z.number().nonnegative().optional(),
  retry429: Retry429ConfigSchema.optional(),
  routes: z.array(RouteQueueConfigSchema).optional(),
});

export type ConcurrencyConfigInput = z.infer<typeof ConcurrencyConfigSchema>;

// SQLite configuration schema
export const SqliteConfigSchema = z.object({
  type: z.literal("sqlite"),
  path: z.string().optional(),
  /** Optional path to sqlite3 CLI; empty/not set resolves `sqlite3` from PATH only. */
  sqlite3Executable: z.string().optional(),
  /** SQLite backend: auto (native with CLI fallback), native (better-sqlite3), or cli (sqlite3 subprocess). */
  driver: z.enum(["auto", "native", "cli"]).optional(),
});

export type SqliteConfigInput = z.infer<typeof SqliteConfigSchema>;

// PostgreSQL configuration schema
export const PostgresConfigSchema = z.object({
  type: z.literal("postgres"),
  host: z.string().default("localhost"),
  port: z.number().int().positive().default(5432),
  name: z.string().min(1), // database -> name
  user: z.string().min(1),
  password: z.string().optional(),
  ssl: z.boolean().default(false),
});

export type PostgresConfigInput = z.infer<typeof PostgresConfigSchema>;

// Database configuration schema (union type)
export const DatabaseConfigSchema = z.discriminatedUnion("type", [
  SqliteConfigSchema,
  PostgresConfigSchema,
]);

export type DatabaseConfigInput = z.infer<typeof DatabaseConfigSchema>;

// Logging configuration schema
export const LoggingConfigSchema = z.object({
  /** Store request/response bodies in the Logs tab. Defaults to on when unset. */
  storeBodies: z.boolean().optional(),
  store_bodies: z.boolean().optional(),
  /** @deprecated Use `storeBodies`. Read when the new field is absent. */
  enabled: z.boolean().optional(),
  database: DatabaseConfigSchema.optional(),
  /** Request-log retention; each limit uses 0 for unlimited. */
  retention: z
    .object({
      maxAgeDays: z.number().nonnegative().optional(),
      metricsMaxAgeDays: z.number().nonnegative().optional(),
      maxRows: z.number().int().nonnegative().optional(),
      /** SQLite only: cap on live data in logs.db, oldest rows are dropped first. */
      maxSizeMB: z.number().nonnegative().optional(),
    })
    .optional(),
  /** Per-body cap for stored request/response bodies, in bytes; 0 = unlimited. */
  maxBodyBytes: z.number().int().nonnegative().optional(),
});

export type LoggingConfigInput = z.infer<typeof LoggingConfigSchema>;

// Global web search configuration schema
export const WebSearchConfigSchema = z.object({
  tavily: z
    .object({
      apiKey: z.string().optional(),
      api_key: z.string().optional(),
      searchDepth: z.enum(["basic", "advanced"]).optional(),
      search_depth: z.enum(["basic", "advanced"]).optional(),
      maxResults: z.number().int().min(1).max(10).optional(),
      max_results: z.number().int().min(1).max(10).optional(),
    })
    .optional(),
  parallel: z
    .object({
      apiKey: z.string().optional(),
      api_key: z.string().optional(),
      mode: z.enum(["turbo", "basic", "advanced"]).optional(),
      maxResults: z.number().int().min(1).max(10).optional(),
      max_results: z.number().int().min(1).max(10).optional(),
      publishedAfter: z.string().optional(),
      published_after: z.string().optional(),
      location: z.string().optional(),
      includeDomains: z.array(z.string()).optional(),
      include_domains: z.array(z.string()).optional(),
      excludeDomains: z.array(z.string()).optional(),
      exclude_domains: z.array(z.string()).optional(),
      liveFetch: z.boolean().optional(),
      live_fetch: z.boolean().optional(),
      maxCharsPerResult: z.preprocess(
        val => (val === null ? undefined : val),
        z.number().int().positive().optional()
      ),
      max_chars_per_result: z.preprocess(
        val => (val === null ? undefined : val),
        z.number().int().positive().optional()
      ),
    })
    .optional(),
  providers: z.array(z.string()).optional(),
  defaultSearchBackend: z.string().optional(),
  /** When false, web search is off but `providers` may still list preset assignments. */
  enabled: z.boolean().optional(),
});

export type WebSearchConfigInput = z.infer<typeof WebSearchConfigSchema>;

// Smart routing configuration schema
export const SmartRoutingModelsCacheSchema = z.object({
  ttlSeconds: z.number().int().positive().default(600),
  refreshOnStart: z.boolean().default(true),
  onUpstreamFail: z.enum(["stale", "empty"]).default("stale"),
});

export const SmartRoutingBareModelFallbackSchema = z.object({
  mode: z.enum(["first-match", "reject"]).default("first-match"),
});

export const SmartRoutingModelRuleSchema = z.object({
  pattern: z.string(),
  provider: z.string(),
  model: z.string(),
  enabled: z.boolean().optional(),
});

export type SmartRoutingModelRuleInput = z.infer<typeof SmartRoutingModelRuleSchema>;

export const SmartRoutingConfigSchema = z.object({
  enabled: z.boolean().optional(),
  modelsCache: SmartRoutingModelsCacheSchema.optional(),
  aliasPrefix: z.string().optional(),
  /** When true, catalog display names are `provider · model`. When false, the model name only. */
  catalogProviderPrefix: z.boolean().optional(),
  exclude: z.array(z.string()).optional(),
  include: z.array(z.string()).optional(),
  bareModelFallback: SmartRoutingBareModelFallbackSchema.optional(),
  modelRules: z.array(SmartRoutingModelRuleSchema).optional(),
});

export type SmartRoutingConfigInput = z.infer<typeof SmartRoutingConfigSchema>;

/**
 * Loose file schema: malformed `apiKeys` must not fail the whole file parse
 * (that would drop to defaults and turn auth off). The builder validates entries.
 */
export const ApiKeysFileSchema = z.unknown().optional();

export interface ApiKeyRecord {
  id: string;
  name: string;
  key: string;
  enabled: boolean;
  allowAllProviders: boolean;
  providers: string[];
  createdAt: number;
}

export interface ApiKeysConfig {
  enabled: boolean;
  keys: ApiKeyRecord[];
}

export interface SmartRoutingModelsCacheConfig {
  ttlSeconds: number;
  refreshOnStart: boolean;
  onUpstreamFail: "stale" | "empty";
}

export interface SmartRoutingBareModelFallbackConfig {
  mode: "first-match" | "reject";
}

export interface SmartRoutingModelRule {
  pattern: string;
  provider: string;
  model: string;
  enabled?: boolean;
}

export interface SmartRoutingConfig {
  enabled: boolean;
  modelsCache: SmartRoutingModelsCacheConfig;
  aliasPrefix: string;
  /** Catalog display names include the provider label when true. */
  catalogProviderPrefix: boolean;
  exclude?: string[];
  include?: string[];
  bareModelFallback: SmartRoutingBareModelFallbackConfig;
  modelRules?: SmartRoutingModelRule[];
}

export const ClientVersionDetectionConfigSchema = z.object({
  enabled: z.boolean().optional(),
});

export type ClientVersionDetectionConfigInput = z.infer<typeof ClientVersionDetectionConfigSchema>;

export interface ClientVersionDetectionConfig {
  enabled: boolean;
}

export interface SmartRoutingCatalogEntry {
  publicId: string;
  aliasHash: string;
  providerId: string;
  providerDisplayName?: string;
  protocol: ProviderType;
  upstreamModelId: string;
  displayName?: string;
  legacyAlias?: string;
  source: "custom" | "upstream";
  fetchedAt: number;
}

export interface AliasDriftPeer {
  providerId: string;
  upstreamModelId: string;
}

export interface AliasDrift {
  providerId: string;
  upstreamModelId: string;
  displayName: string;
  oldAlias: string;
  newAlias: string;
  lineIndex: number;
  collision: boolean;
  collisionPeers?: AliasDriftPeer[];
}

// Full file configuration schema
export const FileConfigSchema = z.object({
  configVersion: z.string().optional(),
  server: ServerConfigSchema.optional(),
  providers: z.record(z.string(), ProviderConfigSchema).optional(),
  defaultProvider: z.string().optional(),
  routing: RoutingConfigSchema.optional(),
  concurrency: ConcurrencyConfigSchema.optional(),
  logging: LoggingConfigSchema.optional(),
  webSearch: WebSearchConfigSchema.optional(),
  web_search: WebSearchConfigSchema.optional(),
  smartRouting: SmartRoutingConfigSchema.optional(),
  experiments: z.object({ museAgent: z.boolean().optional() }).optional(),
  clientVersionDetection: ClientVersionDetectionConfigSchema.optional(),
  apiKeys: ApiKeysFileSchema,
});

export type FileConfigInput = z.infer<typeof FileConfigSchema>;

/**
 * SQLite database configuration
 */
export interface SqliteDatabaseConfig {
  type: "sqlite";
  path?: string;
  /** Optional absolute or relative path to the sqlite3 executable; omit to use PATH. */
  sqlite3Executable?: string;
  /** SQLite backend: auto (native with CLI fallback), native (better-sqlite3), or cli (sqlite3 subprocess). */
  driver?: "auto" | "native" | "cli";
}

/**
 * PostgreSQL database configuration
 */
export interface PostgresDatabaseConfig {
  type: "postgres";
  host: string;
  port: number;
  name: string; // database -> name
  user: string;
  password?: string;
  ssl: boolean;
}

/**
 * Database configuration (union type)
 */
export type DatabaseConfig = SqliteDatabaseConfig | PostgresDatabaseConfig;

export interface Provider {
  id: string;
  name: string;
  baseUrl: string;
  mode: ProviderMode;
  providerType: ProviderType;
  apiKey?: string;
  authHeader?: string;
  modelMap?: ModelMapEntry[];
  vlModelMap?: ModelMapEntry[];
  /**
   * When false, configured {@link modelMap}/{@link vlModelMap} are not applied. Default is on (undefined = enabled).
   */
  modelMappingEnabled?: boolean;
  headers?: Record<string, string>;
  enabled?: boolean;
  /** When true, GET /models is served locally from {@link Provider.customModelsList} (no upstream). */
  useCustomModelsList?: boolean;
  /**
   * When {@link useCustomModelsList} is true: one entry per logical model.
   * - `realId` — all three fields default to this value.
   * - `realId;displayName` — display label; alias defaults to realId (GET /models returns real id unless client sends `x-ccrelay-model-alias`).
   * - `realId;displayName;alias` — Cowork-safe wire id when client sends `x-ccrelay-model-alias` (non-empty); otherwise list uses realId.
   * - `realId;;alias` — displayName falls back to realId.
   */
  customModelsList?: string[];
  /**
   * When `azure_openai`, apply Azure Chat Completions sanitization and strict tools
   * even if the upstream hostname is a custom Azure-compatible router.
   * Official `*.cognitiveservices.azure.com` hosts are still matched automatically.
   */
  openaiCompat?: OpenAICompat;
  /**
   * Manual platform rule. Omitted or `auto` matches by hostname, then `openaiCompat`.
   * A built-in rule id forces that rule. `none` applies no platform rule.
   */
  platformRule?: string;
  /**
   * When true, Chat Completions requests merge every `system` and `developer` message
   * into one and place it first. Independent of {@link openaiCompat}. Omitted means off.
   */
  singleLeadingSystem?: boolean;
}

/** Global web search configuration shared across providers. */
export interface WebSearchGlobalConfig {
  tavily?: {
    apiKey?: string;
    searchDepth?: "basic" | "advanced";
    maxResults?: number;
  };
  parallel?: {
    apiKey?: string;
    mode?: "turbo" | "basic" | "advanced";
    maxResults?: number;
    publishedAfter?: string;
    location?: string;
    includeDomains?: string[];
    excludeDomains?: string[];
    liveFetch?: boolean;
    maxCharsPerResult?: number;
  };
  /** Provider IDs assigned to web search (preset list; may be inactive when `enabled` is false). */
  providers?: string[];
  /** Which search backend to use ("tavily" | "parallel"). Defaults to "tavily". */
  defaultSearchBackend?: string;
  /**
   * Master switch for web search interception.
   * Omitted in legacy YAML: treated as enabled when `providers` is non-empty.
   */
  enabled?: boolean;
}

export interface RouterConfig {
  port: number;
  host: string;
  autoStart: boolean;
  /** Secret for Authorization: Bearer on /ccrelay/api/*. Never empty after loadConfig. */
  apiBearerToken: string;
  defaultProvider: string;
  providers: Record<string, Provider>;
  routing: {
    forward: ForwardRule[];
    block: BlockRule[];
  };
  concurrency?: ConcurrencyConfig;
  routeQueues?: RouteQueueConfig[]; // Route-based queue configurations
  /** Upstream socket idle timeout in seconds (`concurrency.upstreamTimeout`); 0 = disabled. */
  upstreamTimeout?: number;
  logging: {
    /** Effective body-storage flag (resolved from storeBodies / enabled). */
    storeBodies: boolean;
    database?: DatabaseConfig;
    /** Resolved `logging.retention`; defaults apply when absent. */
    retention?: LogRetentionPolicy;
    /** Resolved `logging.maxBodyBytes`; 0 = unlimited. */
    maxBodyBytes?: number;
  };
  /** UI language locale; undefined means not yet chosen. */
  locale?: "en" | "zh" | "ja" | "ko";
  /** Global web search config (Tavily API key, etc.) shared across providers. */
  webSearch?: WebSearchGlobalConfig;
  /** Aggregated model routing across providers. */
  smartRouting?: SmartRoutingConfig;
  /** Claude CLI version detection for Client Config dashboard. */
  clientVersionDetection?: ClientVersionDetectionConfig;
  experiments?: FileConfigInput["experiments"];
  /** Optional proxy API keys. Off by default; when enabled, proxy requests need a valid key. */
  apiKeys?: ApiKeysConfig;
}

export interface EventLoopLagSnapshot {
  /** p99 delay of the last completed sample window (ms). */
  p99Ms: number;
  /** Worst delay of the last completed sample window (ms). */
  maxMs: number;
  /** Worst delay seen since the monitor started (ms). */
  peakMs: number;
  sampledAt: number;
}

export interface RouterStatus {
  status: "running" | "stopped";
  currentProvider: string | null;
  providerName?: string;
  providerMode?: ProviderMode;
  port?: number;
  host?: string;
  configError?: string;
  dbAvailable?: boolean;
  eventLoopLag?: EventLoopLagSnapshot;
}

export interface ProvidersResponse {
  providers: ProviderInfo[];
  current: string;
}

export interface ProviderInfo {
  id: string;
  name: string;
  mode: ProviderMode;
  providerType: ProviderType;
  active: boolean;
  enabled: boolean;
  baseUrl?: string;
  apiKey?: string;
  modelMap?: ModelMapEntry[];
  modelMappingEnabled?: boolean;
  useCustomModelsList?: boolean;
  /** @see Provider.customModelsList */
  customModelsList?: string[];
}

export interface ProxyRequest {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: Buffer | null;
}

export interface SwitchResponse {
  status: "ok" | "error";
  provider?: string;
  name?: string;
  message?: string;
  available?: string[];
}

// Log-related types
export type RequestStatus = "pending" | "completed";
export type RouteType = "block" | "passthrough" | "router" | "service";

export interface RequestLogEntry {
  id: number;
  timestamp: number;
  providerId: string;
  providerName: string;
  method: string;
  path: string;
  requestBody?: string;
  responseBody?: string;
  statusCode?: number;
  duration: number;
  success: boolean;
  errorMessage?: string;
  clientId?: string;
  status?: RequestStatus;
  routeType?: RouteType;
}

export interface LogQueryOptions {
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
 * Server instance lock information for leader election
 */
export interface ServerLockInfo {
  instanceId: string;
  pid: number;
  port: number;
  host: string;
  startTime: number;
  lastHeartbeat: number;
}

/**
 * Result of leader election
 */
export interface ElectionResult {
  isLeader: boolean;
  leaderUrl?: string;
  existingLeader?: ServerLockInfo;
}

/**
 * Instance role in the multi-instance setup
 */
export type InstanceRole = "leader" | "follower";

/**
 * Message parameter for Anthropic API
 */
export interface MessageParam {
  role: "user" | "assistant";
  content: string | ContentBlockParam[];
}

/**
 * Content block parameter for Anthropic API
 */
export type ContentBlockParam =
  | TextBlockParam
  | ImageBlockParam
  | ToolUseBlockParam
  | ToolResultBlockParam
  | ThinkingBlockParam
  | ServerToolUseBlockParam
  | ServerToolResultBlockParam;

/**
 * Server-side tool invocation (Anthropic Messages API — executed upstream, no client callback).
 */
export interface ServerToolUseBlockParam {
  type: "server_tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/**
 * Server-side tool result block (Anthropic Messages API — type varies per tool family).
 */
export interface ServerToolResultBlockParam {
  type: string;
  tool_use_id: string;
  content: unknown;
}

/**
 * True when `block` is a server-tool result (`tool_use_id` present, distinct from client `tool_result`).
 */
export function isServerToolResultBlock(block: { type?: string }): boolean {
  if (!block?.type || block.type === "tool_result") {
    return false;
  }
  return typeof (block as Record<string, unknown>).tool_use_id === "string";
}

/**
 * Anthropic request tool definition for server tools (`type` is not `"custom"`).
 */
export interface AnthropicServerToolDef {
  type: string;
  name: string;
  [key: string]: unknown;
}

/**
 * Thinking content block (with optional signature for Gemini)
 */
export interface ThinkingBlockParam {
  type: "thinking";
  thinking: string;
  signature?: string;
}

/**
 * Text content block
 */
export interface TextBlockParam {
  type: "text";
  text: string;
  cache_control?: { type: string; ttl?: string };
}

/**
 * Image content block
 */
export interface ImageBlockParam {
  type: "image";
  source: {
    type: "base64" | "url";
    media_type?: string;
    data?: string;
    url?: string;
  };
}

/**
 * Tool use content block
 */
export interface ToolUseBlockParam {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/**
 * Tool result content block
 */
export interface ToolResultBlockParam {
  type: "tool_result";
  tool_use_id: string;
  content?: string | ContentBlockParam[] | Record<string, unknown>;
}

/**
 * Election state machine states for fine-grained control
 */
export type ElectionState =
  | "idle" // Initial state, not started
  | "electing" // Currently running election
  | "leader" // Won election, but server not started yet
  | "leader_active" // Leader with server running
  | "follower" // Following an active leader
  | "waiting"; // Waiting for a new leader to appear

/**
 * Extended role change information for callbacks
 */
export interface RoleChangeInfo {
  role: InstanceRole;
  state: ElectionState;
  leaderUrl?: string;
  error?: Error;
  /** Set once leadership attempts are exhausted because the port is held by an unresponsive process. */
  portConflict?: PortConflictInfo;
}

export interface PortConflictInfo {
  host: string;
  port: number;
  /** PID of the last CCRelay instance recorded as leader, when known (may be a hung process). */
  holderPid?: number;
}

/**
 * Retry 429 configuration
 */
export interface Retry429Config {
  enabled: boolean;
  maxRetries: number;
  delayMs: number;
}

/**
 * Concurrency control configuration
 */
export interface ConcurrencyConfig {
  enabled: boolean;
  maxWorkers: number;
  maxQueueSize?: number;
  requestTimeout?: number; // Queue wait timeout in seconds
  upstreamTimeout?: number; // Upstream idle timeout in seconds (0 = disabled)
  retry429?: Retry429Config;
}

/**
 * Route-based queue configuration for handling specific paths with different concurrency
 */
export interface RouteQueueConfig {
  pattern: string; // Regex pattern to match request path
  maxWorkers: number;
  maxQueueSize?: number;
  requestTimeout?: number; // Queue wait timeout in seconds
  name?: string;
  compiledPattern?: RegExp; // Compiled regex for matching
}

/**
 * Provider-level concurrency configuration
 */
export interface ProviderConcurrencyConfig {
  maxWorkers?: number;
}

/**
 * Request task for queue processing
 */
export interface RequestTask {
  id: string;
  method: string;
  targetUrl: string;
  headers: Record<string, string>;
  body: Buffer | null;
  provider: Provider;
  /** Original inbound URL path (before upstream rewrite); used for diagnostics. */
  inboundPath: string;
  requestPath: string;
  requestBodyLog?: string;
  originalRequestBody?: string;
  isOpenAIProvider: boolean;
  /** Inbound client API surface; drives response conversion */
  clientSurface: ApiSurface;
  originalModel?: string;
  clientId: string;
  attempt?: number;
  priority?: number;
  timeout?: number;
  createdAt: number;
  /** Client request arrival time (ms epoch); used for total_ms. */
  requestReceiveStart?: number;
  /** When the task was enqueued (ms epoch); set by ConcurrencyManager. */
  queuedAt?: number;
  /** When queue worker started executing (ms epoch); set by ConcurrencyManager. */
  startedAt?: number;
  /** Client had `stream: true` on POST /v1/responses; response may be synthesized as SSE */
  responsesStreamRequested?: boolean;
  /** Client had `stream: true` on cross-protocol POST /v1/chat/completions; response may be synthesized as SSE */
  streamRequested?: boolean;
  /** Fields from client's /v1/responses body echoed into response shells */
  originalResponsesEcho?: ResponsesRequestEcho;
  /** Streaming handler finished writing successfully (avoids disconnect false positives) */
  streamCompleted?: boolean;
  /** Optional response object for streaming support in queue mode */
  res?: http.ServerResponse;
  /** Whether the task has been cancelled */
  cancelled?: boolean;
  /** Reason for cancellation */
  cancelledReason?: string;
  /** AbortController for cancelling the underlying HTTP request */
  abortController?: AbortController;
  /** Client Anthropic Messages request declares hosted web search — enables SSE response normalization */
  hasHostedWebSearch?: boolean;
  /** Upstream JSON wire shape for conversion (e.g. OpenAI Responses after platform request override). */
  upstreamResponseFormat?: string;
  /** Protocol the request was sent to the upstream in. */
  upstreamWire?: "anthropic" | "chat" | "responses";
  /** Authenticated ccrelay API key id; omitted for management-token (Chat UI) traffic. */
  apiKeyId?: string;
  /**
   * Provider allow list for the authenticated key. Undefined means unrestricted
   * (feature off, management token, or `allowAllProviders`).
   */
  apiKeyAllowedProviders?: string[];
}

/**
 * Task execution result
 */
export interface ProxyResult {
  statusCode: number;
  headers: Record<string, string | string[]>;
  body?: Buffer | string;
  error?: Error;
  duration: number;
  responseBodyChunks?: Buffer[];
  originalResponseBody?: string;
  errorMessage?: string;
  /** Whether the response was streamed directly to client */
  streamed?: boolean;
  /** True when streamed bytes were flushed before downstream closed (lifecycle / logging only) */
  streamCompleted?: boolean;
}

/**
 * Task status
 */
export type TaskStatus = "pending" | "running" | "completed" | "failed" | "timeout";

/**
 * Queue statistics
 */
export interface QueueStats {
  queueLength: number;
  activeWorkers: number;
  maxWorkers: number;
  totalProcessed: number;
  totalFailed: number;
  avgWaitTime: number;
  avgProcessTime: number;
}

/** Snapshot of a single task in the concurrency queue (processing or waiting). */
export interface QueueTaskSnapshot {
  id: string;
  elapsed: number;
  providerId?: string;
  path?: string;
}

/** Queue stats plus live task snapshots for dashboard / API. */
export interface QueueDetailStats extends QueueStats {
  maxQueueSize: number;
  processingTasks: QueueTaskSnapshot[];
  queuedTasks: QueueTaskSnapshot[];
}

/** Full queue overview (default queue + route-specific queues). */
export interface QueueOverview {
  enabled: boolean;
  message?: string;
  default?: QueueDetailStats | null;
  routes: Record<string, QueueDetailStats>;
  /** Main-thread lag; added by the queue API. */
  eventLoopLag?: EventLoopLagSnapshot;
}

/**
 * Semaphore lease for automatic release
 */
export interface SemaphoreLease extends Disposable {
  release(): void;
}
