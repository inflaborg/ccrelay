import * as yaml from "js-yaml";
import { FileConfigSchema, type BlockRule, type FileConfigInput, type ForwardRule } from "../types";

export const CONFIG_VERSION = "0.2.5";

/** Previous bundled default for `concurrency.requestTimeout` (seconds). */
export const LEGACY_CONCURRENCY_REQUEST_TIMEOUT = 60;

/** Current bundled default: 0 = no queue wait timeout. */
export const DEFAULT_CONCURRENCY_REQUEST_TIMEOUT = 0;

/** Bundled default for `concurrency.upstreamTimeout` (seconds of upstream silence before abort). */
export const DEFAULT_UPSTREAM_TIMEOUT_SECONDS = 600;

// Default config with comments template
export const DEFAULT_CONFIG_YAML = `# CCRelay Configuration
# Docs: https://github.com/inflaborg/ccrelay#configuration
configVersion: "${CONFIG_VERSION}"

# ==================== Server Configuration ====================
server:
  port: 7575                    # Proxy server port
  host: "127.0.0.1"             # Bind address
  autoStart: true               # Auto-start server when extension loads
  # apiBearerToken: (optional — auto-generated and written on first load if omitted)

# ==================== Provider Configuration ====================
providers:
  official:
    name: "Claude Official"
    baseUrl: "https://api.anthropic.com"
    mode: "passthrough"         # passthrough | inject
    providerType: "anthropic"   # anthropic | openai | openai_chat | openai_responses
    enabled: true

  # Example: Astraflow (UCloud) — OpenAI-compatible, 200+ models
  # astraflow:
  #   name: "Astraflow Global"
  #   baseUrl: "https://api-us-ca.umodelverse.ai/v1"   # China: https://api.modelverse.cn/v1
  #   mode: "inject"
  #   providerType: "openai_chat"
  #   apiKey: "\${ASTRAFLOW_API_KEY}"                  # China: \${ASTRAFLOW_CN_API_KEY}
  #   authHeader: "authorization"
  #   enabled: true

  # Example: Custom provider
  # custom:
  #   name: "Custom Provider"
  #   baseUrl: "https://api.example.com/anthropic"
  #   mode: "inject"
  #   providerType: "anthropic"
  #   apiKey: "\${API_KEY}"      # Supports environment variables
  #   authHeader: "authorization"
  #   modelMap:
  #     - { pattern: "claude-*", model: "custom-model" }
  #   model_mapping_enabled: false   # optional: keep maps in config but disable remap (default: true)
  #   enabled: true

# Default provider ID
defaultProvider: "official"

# ==================== Smart Routing ====================
# Aggregates all provider model lists; routes by <providerId>:<modelId>.
smartRouting:
  enabled: false
  aliasPrefix: "claude-"
  # Catalog display names are "provider · model" when true, and the model name alone when false.
  catalogProviderPrefix: true
  modelsCache:
    ttlSeconds: 600
    refreshOnStart: true
    onUpstreamFail: stale
  bareModelFallback:
    mode: first-match
  # Custom model routing (checked before aggregated catalog). Not listed in /v1/models.
  # modelRules:
  #   - pattern: "my-sonnet"
  #     provider: openrouter
  #     model: anthropic/claude-3.5-sonnet

# ==================== Client Version Detection ====================
# Dashboard Client Config: scan Claude Desktop bundles and run claude --version.
clientVersionDetection:
  enabled: true

# ==================== Routing Configuration ====================
routing:
  # Forward rules: path → provider mapping. First match wins.
  # provider: "auto" = current active provider; or a specific provider ID.
  # Unmatched paths return 404.
  forward:
    - path: "/v1/messages"
      provider: "auto"
    - path: "/v1/chat/completions"
      provider: "auto"
    - path: "/v1/responses"
      provider: "auto"
    - path: "/v1/models"
      provider: "auto"
    - path: "/v1/models/*"
      provider: "auto"
    - path: "/v1/messages/count_tokens"
      provider: "auto"
    # OpenAI-prefixed — base URL e.g. http://127.0.0.1:7575/openai (SDK path rewritten upstream)
    - path: "/openai/chat/completions"
      provider: "auto"
    - path: "/openai/responses"
      provider: "auto"
    - path: "/openai/models"
      provider: "auto"
    - path: "/openai/models/*"
      provider: "auto"
    # Anthropic-prefixed — base URL e.g. http://127.0.0.1:7575/anthropic
    - path: "/anthropic/v1/messages"
      provider: "auto"
    - path: "/anthropic/v1/models"
      provider: "auto"
    - path: "/anthropic/v1/models/*"
      provider: "auto"
    - path: "/anthropic/v1/messages/count_tokens"
      provider: "auto"

  # Block rules: return custom response instead of forwarding.
  # Checked before forward. Optional condition.providers: rule applies only when current provider id is in the list (allowlist).
  # Optional condition.providerNot: skip when current id is in the list.
  block:
    - path: "/api/event_logging/*"
      response: ""
      code: 200
    - path: "/v1/messages/count_tokens"
      response: '{"input_tokens": 0}'
      code: 200
    - path: "/v1/users/*"
      condition:
        providerNot: ["official"]
      response: ""
      code: 200
    - path: "/v1/organizations/*"
      condition:
        providerNot: ["official"]
      response: ""
      code: 200
    - path: "/anthropic/v1/users/*"
      condition:
        providerNot: ["official"]
      response: ""
      code: 200
    - path: "/anthropic/v1/organizations/*"
      condition:
        providerNot: ["official"]
      response: ""
      code: 200

# ==================== Concurrency Control ====================
concurrency:
  enabled: true                 # Enable concurrency queue
  maxWorkers: 3                 # Maximum concurrent workers
  maxQueueSize: 100             # Maximum queue size (0=unlimited)

  # Queue wait timeout (seconds): how long a request may wait for a free worker
  # Requests exceeding this will return 503
  # 0 or not set = unlimited
  requestTimeout: 0

  # Upstream idle timeout (seconds): abort when the upstream sends no bytes for this long
  # (covers time-to-first-byte and stalls mid-stream). Returns 504 / an SSE error frame.
  # 0 = disabled
  upstreamTimeout: 600

  # 429 Retry configuration
  retry429:
    enabled: false              # Enable automatic retry on 429 responses
    maxRetries: 3               # Maximum retry attempts
    delayMs: 1000               # Delay between retries (milliseconds)

  # Per-route queue configuration
  routes:
    - pattern: "/v1/messages/count_tokens"
      name: "count_tokens"
      maxWorkers: 30
      maxQueueSize: 1000

# ==================== Logging Storage ====================
logging:
  storeBodies: true             # Store request/response bodies in the Logs tab
  maxBodyBytes: 1048576         # Per-body cap for stored bodies (bytes, 0 = unlimited)

  # Request-log retention, applied ~1 min after start and then hourly (0 = unlimited)
  retention:
    maxAgeDays: 30
    maxRows: 10000
    maxSizeMB: 256              # SQLite only: oldest rows are dropped above this size

  database:
    type: "sqlite"              # sqlite | postgres
    # SQLite configuration (default)
    path: ""                    # Empty = ~/.ccrelay/logs.db
    # Optional sqlite3 CLI path; empty = resolve from PATH only
    # sqlite3_executable: ""

    # PostgreSQL configuration
    # type: "postgres"
    # host: "localhost"
    # port: 5432
    # name: "ccrelay"
    # user: ""
    # password: "\${POSTGRES_PASSWORD}"
    # ssl: false

# ==================== API Keys ====================
# Off by default. When enabled, every proxy request needs a valid key.
apiKeys:
  enabled: false
  keys: []
`;

/**
 * Default configuration object (parsed from DEFAULT_CONFIG_YAML)
 */
export function getDefaultConfig(): FileConfigInput {
  const parsed = yaml.load(DEFAULT_CONFIG_YAML);
  return FileConfigSchema.parse(parsed);
}

/** Bundled forward + block rules from `DEFAULT_CONFIG_YAML` (Settings “restore routing defaults”). */
export function getDefaultRoutingSettings(): {
  forward: ForwardRule[];
  block: BlockRule[];
} {
  const d = getDefaultConfig();
  const r = d.routing;
  return {
    forward: [...(r?.forward ?? [])],
    block: [...(r?.block ?? [])],
  };
}
