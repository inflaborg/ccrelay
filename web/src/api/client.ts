import {
  mergeMuseFrame,
  type MuseFrame,
  type MuseStatus,
  type MuseAction,
  type MuseView,
} from "@ccrelay/shared/muse";
import type { StorageStatus } from "@ccrelay/shared/logStorage";
import type {
  ModelProfilesResponse,
  ModelIdentity,
  ModelCapabilities,
  CodexOverrides,
} from "@ccrelay/model-meta";
import type {
  ProvidersResponse,
  ServerStatus,
  SwitchResponse,
  LogEntry,
  LogsResponse,
  LogsQuery,
  LogStats,
  ProviderDetailStats,
  VersionResponse,
  UpdateCheckResponse,
  AddProviderRequest,
  AddProviderResponse,
  DuplicateProviderRequest,
  DuplicateProviderResponse,
  RenameProviderRequest,
  RenameProviderResponse,
  DeleteProviderResponse,
  ReloadConfigResponse,
  ExportProvidersResponse,
  ImportProvidersResponse,
  ClientConfigGetResponse,
  ClaudeDefaultModels,
  SettingsConfig,
  PatchConfigResponse,
  StatsRange,
  QueueOverviewResponse,
  WizardProbeModelsRequest,
  WizardProbeModelsResponse,
  WizardEndpointTestRequest,
  WizardEndpointTestResponse,
  RuleTestRequest,
  RuleTestEvent,
  ProtocolDetectRequest,
  ProtocolDetectResponse,
  SmartRoutingCatalogResponse,
  AliasDriftResponse,
  WebSearchStatusResponse,
  WebSearchResponse,
  WebFetchResponse,
  ApiKeysListResponse,
  ApiKeyListItem,
  ApiKeyDetailStats,
} from "../types/api";
import { fetchServerStatus } from "./serverReachability";

// Re-export types for convenience
export type { LogEntry, LogsQuery };

export interface UpdateDownloadProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

// Extend Window interface for custom property
declare global {
  interface Window {
    CCRELAY_API_URL?: string;
    /** Injected by VS Code / Cursor dashboard & log viewer webviews for /ccrelay/api Bearer auth */
    CCRELAY_API_BEARER?: string;
    /** Injected by VS Code webviews from backend config.server.locale */
    CCRELAY_LOCALE?: string;
    /** Injected by Electron desktop when native auto-update is active */
    CCRELAY_NATIVE_UPDATER?: boolean;
    /** Injected by Electron desktop: process.platform (darwin/win32/linux) */
    CCRELAY_DESKTOP_PLATFORM?: string;
    /** Injected by Electron desktop: update feed channel (`prod` | `dev`) */
    CCRELAY_UPDATE_CHANNEL?: string;
    /** Preload bridge for frameless window controls and native update progress */
    ccrelayDesktop?: {
      platform: string;
      minimize: () => Promise<void>;
      toggleMaximize: () => Promise<void>;
      close: () => Promise<void>;
      isMaximized: () => Promise<boolean>;
      onMaximizedChange: (callback: (maximized: boolean) => void) => () => void;
      getUpdateDownloadProgress?: () => Promise<UpdateDownloadProgress | null>;
      onUpdateDownloadProgress?: (
        callback: (progress: UpdateDownloadProgress | null) => void
      ) => () => void;
    };
  }
}

function buildDefaultHeaders(includeJsonBody: boolean): Record<string, string> {
  const h: Record<string, string> = {};
  if (includeJsonBody) {
    h["Content-Type"] = "application/json";
  }
  const bearer =
    typeof window !== "undefined" && typeof window.CCRELAY_API_BEARER === "string"
      ? window.CCRELAY_API_BEARER.trim()
      : "";
  if (bearer.length > 0) {
    h.Authorization = `Bearer ${bearer}`;
  }
  return h;
}

// Check for injected API URL (VSCode webview) or use relative path (dev server)
const API_BASE = window.CCRELAY_API_URL ? `${window.CCRELAY_API_URL}/ccrelay/api` : "/ccrelay/api";

async function fetchAPI<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    headers: {
      ...buildDefaultHeaders(true),
      ...options?.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "Unknown error" }));
    throw new Error(error.message || error.error || `HTTP ${response.status}`);
  }

  return response.json();
}

/** POST helper: parses JSON on any 2xx; throws only when HTTP status is not ok (e.g. 400). */
async function fetchWizardPostJson<T>(
  endpoint: string,
  body: unknown,
  signal?: AbortSignal
): Promise<T> {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    method: "POST",
    headers: buildDefaultHeaders(true),
    body: JSON.stringify(body),
    signal,
  });
  const data = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) {
    throw new Error(data.message || `HTTP ${response.status}`);
  }
  return data as T;
}

// A separate export lets the VS Code webview build omit the desktop client.
export const museApi = {
  status: () => fetchAPI<MuseStatus>("/muse"),
  action: (action: MuseAction) =>
    fetchAPI<MuseStatus>("/muse", { method: "POST", body: JSON.stringify(action) }),
  async watch(signal: AbortSignal, update: (state: MuseView) => void) {
    const response = await fetch(`${API_BASE}/muse/events`, {
      headers: buildDefaultHeaders(false),
      signal,
    });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let previous: MuseView | undefined;
    let pending = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        const lines = (pending + value).split("\n");
        pending = lines.pop() ?? "";
        for (const line of lines)
          if (line.startsWith("data: ")) {
            previous = mergeMuseFrame(JSON.parse(line.slice(6)) as MuseFrame, previous);
            update(previous);
          }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  },
};

export const api = {
  // Status
  getStatus: (): Promise<ServerStatus> => fetchServerStatus(),

  // Providers
  getProviders: (): Promise<ProvidersResponse> => fetchAPI<ProvidersResponse>("/providers"),

  switchProvider: (providerId: string): Promise<SwitchResponse> =>
    fetchAPI<SwitchResponse>("/switch", {
      method: "POST",
      body: JSON.stringify({ provider: providerId }),
    }),

  addProvider: (data: AddProviderRequest): Promise<AddProviderResponse> =>
    fetchAPI<AddProviderResponse>("/providers", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  duplicateProvider: (data: DuplicateProviderRequest): Promise<DuplicateProviderResponse> =>
    fetchAPI<DuplicateProviderResponse>("/providers/duplicate", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  renameProvider: (data: RenameProviderRequest): Promise<RenameProviderResponse> =>
    fetchAPI<RenameProviderResponse>("/providers/rename", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  deleteProvider: (id: string): Promise<DeleteProviderResponse> =>
    fetchAPI<DeleteProviderResponse>(`/providers/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  exportProviders: (ids: string[]): Promise<ExportProvidersResponse> =>
    fetchAPI<ExportProvidersResponse>("/providers/export", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),

  importProviders: (providers: AddProviderRequest[]): Promise<ImportProvidersResponse> =>
    fetchAPI<ImportProvidersResponse>("/providers/import", {
      method: "POST",
      body: JSON.stringify({ providers }),
    }),

  reloadConfig: (): Promise<ReloadConfigResponse> =>
    fetchAPI<ReloadConfigResponse>("/reload", {
      method: "POST",
    }),

  // Logs
  logStorage: (clean = false) =>
    fetchAPI<StorageStatus>(
      "/logs/storage",
      clean ? { method: "POST", body: JSON.stringify({ confirm: true }) } : undefined
    ),
  getLogs: (query: LogsQuery = {}): Promise<LogsResponse> => {
    const params = new URLSearchParams();
    if (query.limit) params.append("limit", query.limit.toString());
    if (query.offset) params.append("offset", query.offset.toString());
    if (query.providerId) params.append("providerId", query.providerId);
    if (query.method) params.append("method", query.method);
    if (query.pathPattern) params.append("pathPattern", query.pathPattern);
    if (query.hasError !== undefined) params.append("hasError", query.hasError.toString());
    if (query.startTime !== undefined) params.append("startTime", query.startTime.toString());
    if (query.endTime !== undefined) params.append("endTime", query.endTime.toString());
    if (query.minDuration !== undefined) params.append("minDuration", query.minDuration.toString());
    if (query.maxDuration !== undefined) params.append("maxDuration", query.maxDuration.toString());

    return fetchAPI<LogsResponse>(`/logs?${params.toString()}`);
  },

  getLogById: (id: number): Promise<{ log: LogEntry | null }> =>
    fetchAPI<{ log: LogEntry | null }>(`/logs/${id}`),

  getLogsByIds: (ids: number[], signal?: AbortSignal): Promise<{ logs: LogEntry[] }> =>
    fetchAPI<{ logs: LogEntry[] }>("/logs/batch", {
      signal,
      method: "POST",
      body: JSON.stringify({ ids }),
    }),

  deleteLogs: (ids: number[]): Promise<void> =>
    fetchAPI<void>("/logs", {
      method: "DELETE",
      body: JSON.stringify({ ids }),
    }),

  clearAllLogs: (): Promise<void> =>
    fetchAPI<void>("/logs", {
      method: "DELETE",
      body: JSON.stringify({ clearAll: true }),
    }),

  clearAllMetrics: (): Promise<void> =>
    fetchAPI<void>("/stats", {
      method: "DELETE",
    }),

  // Stats
  getStats: (range?: StatsRange): Promise<LogStats> => {
    const params = range && range !== "all" ? `?range=${range}` : "";
    return fetchAPI<LogStats>(`/stats${params}`);
  },

  getProviderStats: (providerId: string, range?: StatsRange): Promise<ProviderDetailStats> => {
    const params = range && range !== "all" ? `?range=${range}` : "";
    return fetchAPI<ProviderDetailStats>(
      `/stats/providers/${encodeURIComponent(providerId)}${params}`
    );
  },

  getWebSearchStatus: (): Promise<WebSearchStatusResponse> =>
    fetchAPI<WebSearchStatusResponse>("/web-search"),

  webSearch: (query: string): Promise<WebSearchResponse> =>
    fetchAPI<WebSearchResponse>("/web-search", {
      method: "POST",
      body: JSON.stringify({ query }),
    }),

  webFetch: (url: string, query?: string): Promise<WebFetchResponse> =>
    fetchAPI<WebFetchResponse>("/web-fetch", {
      method: "POST",
      body: JSON.stringify(query ? { url, query } : { url }),
    }),

  getQueueStats: (): Promise<QueueOverviewResponse> => fetchAPI<QueueOverviewResponse>("/queue"),

  // Version
  getVersion: (): Promise<VersionResponse> => fetchAPI<VersionResponse>("/version"),

  getUpdateCheck: (): Promise<UpdateCheckResponse> =>
    fetchAPI<UpdateCheckResponse>("/update-check"),

  triggerUpdateCheck: async (): Promise<UpdateCheckResponse> => {
    const response = await fetch(`${API_BASE}/update-check`, {
      method: "POST",
      headers: buildDefaultHeaders(false),
    });
    if (!response.ok) {
      throw new Error(`Update check failed: ${response.status}`);
    }
    return (await response.json()) as UpdateCheckResponse;
  },

  getModelProfiles: (): Promise<ModelProfilesResponse> => fetchAPI("/model-meta"),
  saveModelProfile: (
    body: ModelIdentity &
      ({ scope: "global"; values: ModelCapabilities } | { scope: "codex"; values: CodexOverrides })
  ): Promise<ModelProfilesResponse> =>
    fetchAPI("/model-meta", { method: "POST", body: JSON.stringify(body) }),
  getClientConfig: (): Promise<ClientConfigGetResponse> =>
    fetchAPI<ClientConfigGetResponse>("/client-config"),

  applyClientConfig: async (body: {
    target: "claudeCode" | "codex" | "claudeDesktop";
    overwrite?: boolean;
    model?: string;
    restore?: boolean;
    restoreMode?: "backup" | "official";
    patchClaudeModelsOnly?: boolean;
    patchCodexModelOnly?: boolean;
    patchApiKeyOnly?: boolean;
    claudeDefaultModels?: ClaudeDefaultModels;
    codexVision?: { inherit?: boolean; all: boolean; modelIds: string[] };
    codexExclude?: {
      protocols: Array<"anthropic" | "openai" | "openai_chat" | "openai_responses">;
      modelIds: string[];
    };
    codexPrimaryModel?: string;
    apiKeyId?: string;
  }) => {
    const response = await fetch(`${API_BASE}/client-config/apply`, {
      method: "POST",
      headers: {
        ...buildDefaultHeaders(true),
      },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as { message?: string; status?: string };
    if (response.status === 409) {
      const err = new Error(data.message || "Confirm overwrite to apply CCRelay settings");
      (err as Error & { status: number }).status = 409;
      throw err;
    }
    if (!response.ok) {
      throw new Error(data.message || `HTTP ${response.status}`);
    }
    return data as { status: string; message?: string; skipped?: number };
  },

  // Settings
  getConfig: (): Promise<SettingsConfig> => fetchAPI<SettingsConfig>("/config"),

  patchConfig: (body: {
    section: string;
    data?: Record<string, unknown>;
    resetRoutingDefaults?: boolean;
  }): Promise<PatchConfigResponse> =>
    fetchAPI<PatchConfigResponse>("/config", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  wizardProbeModels: (
    body: WizardProbeModelsRequest,
    signal?: AbortSignal
  ): Promise<WizardProbeModelsResponse> =>
    fetchWizardPostJson<WizardProbeModelsResponse>("/wizard/probe-models", body, signal),

  wizardEndpointTest: (
    body: WizardEndpointTestRequest,
    signal?: AbortSignal
  ): Promise<WizardEndpointTestResponse> =>
    fetchWizardPostJson<WizardEndpointTestResponse>("/wizard/endpoint-test", body, signal),

  wizardProtocolDetect: (
    body: ProtocolDetectRequest,
    signal?: AbortSignal
  ): Promise<ProtocolDetectResponse> =>
    fetchWizardPostJson<ProtocolDetectResponse>("/wizard/protocol-detect", body, signal),

  wizardRuleTest: async (
    body: RuleTestRequest,
    signal: AbortSignal | undefined,
    onEvent: (event: RuleTestEvent) => void
  ): Promise<void> => {
    const response = await fetch(`${API_BASE}/wizard/rule-test`, {
      method: "POST",
      headers: buildDefaultHeaders(true),
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      throw new Error(data.message || data.error || `HTTP ${response.status}`);
    }
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error("Empty rule-test stream");
    }
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) {
          onEvent(JSON.parse(trimmed) as RuleTestEvent);
        }
      }
    }
    const tail = buffer.trim();
    if (tail) {
      onEvent(JSON.parse(tail) as RuleTestEvent);
    }
  },

  getSmartRoutingCatalog: (): Promise<SmartRoutingCatalogResponse> =>
    fetchAPI("/smart-routing/catalog"),

  refreshSmartRoutingCatalog: (providerId?: string): Promise<SmartRoutingCatalogResponse> =>
    fetchAPI(
      `/smart-routing/refresh${providerId ? `?providerId=${encodeURIComponent(providerId)}` : ""}`,
      { method: "POST", headers: buildDefaultHeaders(false) }
    ),

  getSmartRoutingAliasDrift: (): Promise<AliasDriftResponse> =>
    fetchAPI("/smart-routing/alias-drift"),

  applySmartRoutingAliasDrift: (body: {
    updates: Array<{ providerId: string; lineIndex: number }>;
  }): Promise<{ status: string }> =>
    fetchAPI("/smart-routing/alias-drift/apply", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getApiKeys: (): Promise<ApiKeysListResponse> => fetchAPI("/api-keys"),

  setApiKeysEnabled: (enabled: boolean): Promise<{ enabled: boolean }> =>
    fetchAPI("/api-keys", { method: "PATCH", body: JSON.stringify({ enabled }) }),

  createApiKey: (body: {
    name: string;
    allowAllProviders: boolean;
    providers: string[];
  }): Promise<ApiKeyListItem & { key: string }> =>
    fetchAPI("/api-keys", { method: "POST", body: JSON.stringify(body) }),

  updateApiKey: (
    id: string,
    body: {
      name?: string;
      enabled?: boolean;
      allowAllProviders?: boolean;
      providers?: string[];
    }
  ): Promise<ApiKeyListItem> =>
    fetchAPI(`/api-keys/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteApiKey: (id: string): Promise<{ ok: boolean }> =>
    fetchAPI(`/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" }),

  getApiKeySecret: (id: string): Promise<{ id: string; key: string }> =>
    fetchAPI(`/api-keys/${encodeURIComponent(id)}/secret`),

  getApiKeyUsage: (id: string, range: StatsRange = "7d"): Promise<ApiKeyDetailStats> =>
    fetchAPI(`/api-keys/${encodeURIComponent(id)}/usage?range=${range}`),
};
