// API Response Types

// Model map entry type (pattern -> model mapping)
export interface ModelMapEntry {
  pattern: string;
  model: string;
}

export interface Provider {
  id: string;
  name: string;
  mode: "inject" | "passthrough";
  providerType: "anthropic" | "openai" | "openai_chat" | "openai_responses";
  baseUrl?: string;
  active: boolean;
  enabled: boolean;
  apiKey?: string;
  modelMap?: ModelMapEntry[];
  /** When false, model maps are kept but not applied. Default true (omit = enabled). */
  modelMappingEnabled?: boolean;
  useCustomModelsList?: boolean;
  /** Each entry: `realId`, `realId;displayName`, or `realId;displayName;alias` (see Provider.customModelsList). */
  customModelsList?: string[];
  /** Read-only: true when this provider ID is in the global webSearch.providers list. */
  webSearchEnabled?: boolean;
  /** When `azure_openai`, apply Azure Chat Completions sanitization (custom domains). */
  openaiCompat?: "default" | "azure_openai";
  /** Manual platform rule. Omit or `auto` to match by hostname. */
  platformRule?: string;
  /** When true, merge Chat system/developer messages into one leading system. */
  singleLeadingSystem?: boolean;
}

export interface ProvidersResponse {
  providers: Provider[];
  current: string;
}

export interface ServerStatus {
  status: "running" | "stopped";
  currentProvider: string;
  providerName: string | null;
  providerMode: "inject" | "passthrough" | null;
  port: number;
  host: string;
  configError?: string;
  dbAvailable?: boolean;
}

export interface SwitchRequest {
  provider: string;
}

export interface SwitchResponse {
  status: "ok" | "error";
  provider?: string;
  name?: string;
  message?: string;
  available?: string[];
}

// Add Provider Request
export interface AddProviderRequest {
  previousId?: string;
  id: string;
  name: string;
  baseUrl: string;
  providerType: "anthropic" | "openai" | "openai_chat" | "openai_responses";
  mode: "passthrough" | "inject";
  apiKey?: string;
  enabled?: boolean;
  // Advanced options
  authHeader?: string;
  modelMap?: ModelMapEntry[];
  vlModelMap?: ModelMapEntry[];
  /** When false, configured maps are not applied. Default true. */
  modelMappingEnabled?: boolean;
  headers?: Record<string, string>;
  useCustomModelsList?: boolean;
  /** Each entry: `realId`, `realId;displayName`, or `realId;displayName;alias` (see Provider.customModelsList). */
  customModelsList?: string[];
  /** When `azure_openai`, apply Azure Chat Completions sanitization (custom domains). */
  openaiCompat?: "default" | "azure_openai";
  /** Manual platform rule. Omit or `auto` to match by hostname. */
  platformRule?: string;
  /** When true, merge Chat system/developer messages into one leading system. */
  singleLeadingSystem?: boolean;
}

export interface AddProviderResponse {
  status: "ok" | "error";
  provider?: Provider;
  message?: string;
}

/** POST /providers/duplicate — client supplies `newId` (e.g. `sourceId + "_copy"`) */
export interface DuplicateProviderRequest {
  sourceId: string;
  newId: string;
  name: string;
}

export interface DuplicateProviderResponse {
  status: "ok" | "error";
  provider?: Pick<Provider, "id" | "name" | "mode" | "providerType" | "baseUrl" | "active">;
  message?: string;
}

/** POST /providers/rename */
export interface RenameProviderRequest {
  oldId: string;
  newId: string;
}

export interface RenameProviderResponse {
  status: "ok" | "error";
  id?: string;
  message?: string;
}

export interface DeleteProviderResponse {
  status: "ok" | "error";
  message?: string;
}

export interface ReloadConfigResponse {
  status: "ok" | "error";
  message?: string;
  providersCount?: number;
}

export interface ExportProvidersResponse {
  providers: AddProviderRequest[];
}

export interface ImportProvidersResponse {
  status: "ok" | "error";
  imported: number;
  ids: string[];
  message?: string;
}

export type RequestStatus = "pending" | "completed";
export type RouteType = "block" | "passthrough" | "router" | "service";

export interface LogEntry {
  id: number;
  timestamp: number;
  providerId: string;
  providerName: string;
  method: string;
  path: string;
  targetUrl?: string;
  model?: string;
  mappedModel?: string;
  requestBody?: string;
  responseBody?: string;
  originalRequestBody?: string;
  originalResponseBody?: string;
  /** Masked JSON string of request headers (sensitive values masked). */
  requestHeaders?: string;
  /** Masked JSON string of response headers (sensitive values masked). */
  responseHeaders?: string;
  statusCode: number;
  duration: number;
  success: boolean;
  errorMessage?: string;
  clientId?: string;
  status?: RequestStatus;
  routeType?: RouteType;
  serviceHandler?: string;
  serviceMeta?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheTokens?: number;
  ttfb?: number;
  queueWaitMs?: number;
  upstreamTtfbMs?: number;
  genMs?: number;
  totalMs?: number;
}

export interface LogsQuery {
  limit?: number;
  offset?: number;
  providerId?: string;
  method?: string;
  pathPattern?: string;
  hasError?: boolean;
  /** Millisecond epoch lower bound (inclusive). */
  startTime?: number;
  /** Millisecond epoch upper bound (inclusive). */
  endTime?: number;
  /** Minimum request duration in ms. */
  minDuration?: number;
  /** Maximum request duration in ms. */
  maxDuration?: number;
}

export interface LogsResponse {
  logs: LogEntry[];
  total: number;
  hasMore: boolean;
}

export interface ProviderBreakdownRow {
  providerId: string;
  providerName: string;
  count: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
  cacheHitRate: number;
}

export interface ProviderModelStatRow {
  model: string;
  count: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
  cacheHitRate: number;
}

export interface ProviderDailyStatRow {
  day: string;
  count: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
}

export interface ProviderDetailStats {
  dbAvailable?: boolean;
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

export interface LogStats {
  dbAvailable?: boolean;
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
  providerBreakdown: ProviderBreakdownRow[];
}

export type StatsRange = "1d" | "7d" | "30d" | "all";

export interface QueueTaskSnapshot {
  id: string;
  elapsed: number;
  providerId?: string;
  path?: string;
}

export interface EventLoopLagSnapshot {
  p99Ms: number;
  maxMs: number;
  peakMs: number;
  sampledAt: number;
}

export interface QueueDetailStats {
  queueLength: number;
  activeWorkers: number;
  maxWorkers: number;
  maxQueueSize: number;
  totalProcessed: number;
  totalFailed: number;
  avgWaitTime: number;
  avgProcessTime: number;
  processingTasks: QueueTaskSnapshot[];
  queuedTasks: QueueTaskSnapshot[];
}

export interface QueueOverviewResponse {
  enabled: boolean;
  message?: string;
  default?: QueueDetailStats | null;
  routes: Record<string, QueueDetailStats>;
  eventLoopLag?: EventLoopLagSnapshot;
}

export interface BlockPattern {
  path: string;
  response: string;
  responseCode?: number;
}

export interface Config {
  port: number;
  host: string;
  autoStart: boolean;
  enableLogStorage: boolean;
  defaultProvider: string;
  providers: Record<string, ProviderConfig>;
  routePatterns: string[];
  passthroughPatterns: string[];
  blockPatterns: BlockPattern[];
  openaiBlockPatterns: BlockPattern[];
}

export interface ProviderConfig {
  name: string;
  baseUrl?: string;
  mode: "inject" | "passthrough";
  authHeader?: string;
  apiKey?: string;
  modelMap?: ModelMapEntry[];
  headers?: Record<string, string>;
}

export interface VersionResponse {
  version: string;
  date: string;
  /** Process that started the server. Absent when core runs without a host app. */
  host?: "vscode" | "electron" | "tauri";
  features: {
    modelExtraction: boolean;
    logListWithoutBody: boolean;
  };
}

export type UpdateCheckStatus = "pending" | "checking" | "idle" | "available";

export interface UpdateCheckResponse {
  status: UpdateCheckStatus;
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  checkedAt?: string;
}

export type ClientConfigItemStatus = "ok" | "missing" | "wrong_target" | "invalid";

export interface ClientConfigField {
  key: string;
  expected: string;
  current?: string;
  ok: boolean;
}

export interface ClientConfigItem {
  status: ClientConfigItemStatus;
  filePath: string;
  fields: ClientConfigField[];
  currentValue?: string;
  customHeaders?: Record<string, string>;
  expectedCustomHeaders?: Record<string, string>;
  modelProvider?: string;
  model?: string;
  message?: string;
  apiKeyName?: string;
  apiKeySealed?: boolean;
  apiKeySetup?: "not_configured" | "missing_key" | "invalid_key" | "valid_key" | "sealed";
}

export interface CodexAvailableModel {
  id: string;
  displayName: string;
  protocol?: "anthropic" | "openai" | "openai_chat" | "openai_responses";
}

export interface ClaudeDefaultModels {
  fable?: string;
  opus?: string;
  sonnet?: string;
  haiku?: string;
  fableDescription?: string;
  opusDescription?: string;
  sonnetDescription?: string;
  haikuDescription?: string;
  fableCapabilities?: string;
  opusCapabilities?: string;
  sonnetCapabilities?: string;
  haikuCapabilities?: string;
}

export interface CodexVisionConfig {
  inherit?: boolean;
  all: boolean;
  modelIds: string[];
}

export interface CodexExcludeConfig {
  protocols: Array<"anthropic" | "openai" | "openai_chat" | "openai_responses">;
  modelIds: string[];
}

export interface ClientConfigGetResponse {
  restoreOptions?: Record<
    "codex" | "claudeCode" | "claudeDesktop",
    {
      backup: "missing" | "original" | "relay" | "invalid";
      officialFields: string[];
    }
  >;
  clientChanges?: Record<"codex" | "claudeCode" | "claudeDesktop", string[]>;
  trackedChanges?: Record<"codex" | "claudeCode" | "claudeDesktop", boolean>;
  expectedAnthropicBase: string;
  expectedCodexBaseUrl: string;
  port: number;
  apiKeysEnabled?: boolean;
  apiKeys?: Array<{
    id: string;
    name: string;
    enabled: boolean;
    allowAllProviders?: boolean;
    providers?: string[];
  }>;
  claudeDesktop: ClientConfigItem | null;
  claudeCode: ClientConfigItem;
  codex: ClientConfigItem;
  codexAvailableModels?: CodexAvailableModel[];
  codexVision?: CodexVisionConfig;
  codexExclude?: CodexExcludeConfig;
  codexPrimaryModel?: string;
  claudeDefaultModels: ClaudeDefaultModels;
  claudeDesktopBundles: ClaudeDesktopBundleVersions;
  claudeCli: ClaudeCliVersionInfo;
}

export interface ClaudeDesktopBundleVersions {
  native: string[];
  vm: string[];
}

export type ClaudeCliVersionStatus =
  | "ok"
  | "not_found"
  | "timeout"
  | "blocked"
  | "disabled"
  | "error";

export interface ClaudeCliVersionInfo {
  status: ClaudeCliVersionStatus;
  version?: string;
  errorCode?: string;
  message?: string;
}

// Settings API types
export interface SettingsConfig {
  availableExperiments?: { museAgent?: boolean };
  experiments?: { museAgent?: boolean };
  logging: LoggingSettings;
  concurrency: ConcurrencySettings;
  server: ServerSettings;
  routing: RoutingSettings;
  /** Bundled default forward/block (read-only preview + "restore defaults" in editor until Save). */
  routingDefaults?: RoutingSettings;
  webSearch?: WebSearchSettings;
  smartRouting?: SmartRoutingSettings;
  clientVersionDetection?: ClientVersionDetectionSettings;
}

export interface ClientVersionDetectionSettings {
  enabled?: boolean;
}

export interface SmartRoutingModelRule {
  pattern: string;
  provider: string;
  model: string;
  enabled?: boolean;
}

export interface SmartRoutingSettings {
  enabled?: boolean;
  aliasPrefix?: string;
  /** When false, catalog display names omit the provider prefix. Default true. */
  catalogProviderPrefix?: boolean;
  modelsCache?: {
    ttlSeconds?: number;
    refreshOnStart?: boolean;
    onUpstreamFail?: "stale" | "empty";
  };
  exclude?: string[];
  include?: string[];
  bareModelFallback?: {
    mode?: "first-match" | "reject";
  };
  modelRules?: SmartRoutingModelRule[];
}

export interface SmartRoutingCatalogEntry {
  publicId: string;
  aliasHash: string;
  providerId: string;
  providerDisplayName?: string;
  protocol: "anthropic" | "openai" | "openai_chat" | "openai_responses";
  upstreamModelId: string;
  displayName?: string;
  legacyAlias?: string;
  source: "custom" | "upstream";
  fetchedAt: number;
}

export type SmartRoutingProviderErrorCode = "auth" | "network" | "format" | "missing_key";

export interface SmartRoutingProviderError {
  providerId: string;
  errorCode: SmartRoutingProviderErrorCode;
}

export interface SmartRoutingCatalogStats {
  providerCount: number;
  modelCount: number;
  lastRefreshedAt?: number;
}

export interface SmartRoutingCatalogResponse {
  enabled: boolean;
  entries: SmartRoutingCatalogEntry[];
  stats: SmartRoutingCatalogStats;
  providerErrors: SmartRoutingProviderError[];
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

export interface AliasDriftResponse {
  drifts: AliasDrift[];
}

export interface WebSearchSettings {
  /** Master switch; when omitted, legacy behavior uses non-empty `providers` as enabled. */
  enabled?: boolean;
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
  providers?: string[];
  defaultSearchBackend?: string;
}

export interface WebSearchStatusResponse {
  available: boolean;
  enabled?: boolean;
  backend?: string;
  /** True when Capabilities web search feature is enabled (Tavily Extract or direct fetch). */
  fetchAvailable?: boolean;
  fetchBackend?: "tavily" | "direct";
}

export interface WebSearchResultItem {
  title: string;
  url: string;
  content: string;
}

export interface WebSearchResponse {
  available: boolean;
  backend?: string;
  query: string;
  answer: string | null;
  results: WebSearchResultItem[];
  error?: string;
}

export interface WebFetchResponse {
  available: boolean;
  url: string;
  finalUrl: string;
  title?: string;
  content: string;
  backend: "tavily" | "direct";
  truncated: boolean;
  contentType?: string;
  error?: string;
}

export interface LoggingSettings {
  retention?: {
    maxAgeDays: number;
    metricsMaxAgeDays?: number;
    maxRows: number;
    maxSizeMB: number;
  };
  /** Store request/response bodies in the Logs tab. */
  storeBodies?: boolean;
  /** Bytes per stored request or response body. Zero means unlimited. */
  maxBodyBytes?: number;
  /** @deprecated Use storeBodies. Kept for older YAML that only set enabled. */
  enabled?: boolean;
  database?: {
    type: "sqlite" | "postgres";
    path?: string;
    /** SQLite only: sqlite3 CLI path; omit or empty uses PATH */
    sqlite3Executable?: string;
    host?: string;
    port?: number;
    name?: string;
    user?: string;
    password?: string;
    ssl?: boolean;
  };
}

export interface ConcurrencySettings {
  enabled: boolean;
  maxWorkers: number;
  maxQueueSize?: number;
  requestTimeout?: number;
  upstreamTimeout?: number;
  retry429?: {
    enabled: boolean;
    maxRetries: number;
    delayMs: number;
  };
  routes?: Array<Record<string, unknown>>;
}

export interface ServerSettings {
  port: number;
  host: string;
  autoStart: boolean;
  locale?: string;
}

export interface RoutingBlockRule {
  path: string;
  condition?: { providers?: string[]; providerNot?: string[] };
  response: string;
  code: number;
}

export interface RoutingSettings {
  forward: Array<{ path: string; provider: string }>;
  block: RoutingBlockRule[];
}

export interface PatchConfigResponse {
  status: string;
  restartRequired?: boolean;
  message?: string;
}

/** Wizard upstream proxy (same-origin; avoids browser CORS to provider APIs) */

export type WizardProviderType = "anthropic" | "openai" | "openai_chat" | "openai_responses";

export interface ProtocolDetectEndpointResult {
  status: "supported" | "unsupported" | "inconclusive";
  httpStatus?: number;
  reason?: string;
}

export interface ProtocolDetectRequest {
  apiKey?: string;
  providerId?: string;
  modelId: string;
  variant: WizardEndpointVariantInput;
}

export interface ProtocolDetectResponse {
  ok: true;
  modelId: string;
  chat: ProtocolDetectEndpointResult;
  responses: ProtocolDetectEndpointResult;
}

export interface WizardProbeModelsRequest {
  baseUrl: string;
  apiKey?: string;
  providerType: WizardProviderType;
  /** When apiKey is missing/masked, resolve the stored secret for this provider. */
  providerId?: string;
}

export type WizardProbeModelsResponse =
  | { ok: true; modelIds: string[] }
  | { ok: false; errorCode: "auth" | "network" | "format" };

export interface WizardEndpointVariantInput {
  id: string;
  name: string;
  baseUrl: string;
  providerType: WizardProviderType;
  mode?: "passthrough" | "inject";
  authHeader?: string;
  headers?: Record<string, string>;
  modelMap?: ModelMapEntry[];
  vlModelMap?: ModelMapEntry[];
  modelMappingEnabled?: boolean;
  openaiCompat?: "default" | "azure_openai";
  platformRule?: string;
  /** When true, merge Chat system/developer messages into one leading system. */
  singleLeadingSystem?: boolean;
  useCustomModelsList?: boolean;
  customModelsList?: string[];
}

export interface RuleTestRequest {
  apiKey?: string;
  providerId?: string;
  modelId: string;
  variant: WizardEndpointVariantInput;
  includeWebSearch?: boolean;
}

export type RuleTestEvent =
  | { type: "start"; candidates: string[]; requestCount: number }
  | {
      type: "case";
      rule: string;
      case: "chat" | "tools" | "web_search" | "stream";
      status: "pass" | "degraded" | "fail" | "unsupported" | "inconclusive";
      reason?: string;
      httpStatus?: number;
      upstreamError?: string;
    }
  | {
      type: "done";
      outcome: "recommended" | "equivalent" | "no_match" | "unreachable";
      rule?: string;
      equivalentRules?: string[];
      reasons: string[];
    };

export interface WizardEndpointTestRequest {
  apiKey?: string;
  /** When apiKey is missing/masked, resolve the stored secret for this provider. */
  providerId?: string;
  modelId: string;
  variants: WizardEndpointVariantInput[];
}

export interface WizardEndpointTestResultLine {
  id: string;
  pass: boolean;
  httpStatus?: number;
  detail?: string;
}

export interface WizardEndpointTestResponse {
  ok: true;
  results: WizardEndpointTestResultLine[];
}

export interface ApiKeyListItem {
  id: string;
  name: string;
  keyMasked: string;
  enabled: boolean;
  allowAllProviders: boolean;
  providers: string[];
  createdAt: number;
  requests: number;
  successCount: number;
  errorCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheTokens: number;
  lastUsed: number | null;
}

export interface ApiKeysListResponse {
  enabled: boolean;
  keys: ApiKeyListItem[];
}

export interface ApiKeyDetailStats {
  dbAvailable?: boolean;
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
  providerBreakdown: Array<{
    providerId: string;
    providerName: string;
    count: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalCacheTokens: number;
    cacheHitRate: number;
  }>;
  modelBreakdown: Array<{
    model: string;
    count: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalCacheTokens: number;
    cacheHitRate: number;
  }>;
  dailyBreakdown: Array<{
    day: string;
    count: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalCacheTokens: number;
  }>;
}
