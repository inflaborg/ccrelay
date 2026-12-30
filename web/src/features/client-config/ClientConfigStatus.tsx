import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  FileCode2,
  Loader2,
  Monitor,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/api/client";
import {
  CLAUDE_CODE_MODEL_CAPABILITIES,
  CODEX_DEFAULT_MODEL,
  claudeCodeDefaultModelsForVersion,
  type ClaudeCodeDefaultModels,
  type ClaudeCodeModelCapability,
} from "@/constants/claudeCodeDefaults";
import type {
  ClientConfigItem,
  ClientConfigItemStatus,
  ClaudeCliVersionInfo,
  ClaudeDefaultModels,
  ClaudeDesktopBundleVersions,
} from "@/types/api";
import ConfigFieldList from "@/features/client-config/ConfigFieldList";
import ClientApiKeySection, {
  CLIENT_API_KEY_SECTION_ID,
  clientApiKeySectionNeeded,
} from "@/features/client-config/ClientApiKeySection";

const metaText = "text-xs text-muted-foreground";
const sectionTitle = "text-sm font-medium";
const monoValue = "text-xs font-mono text-foreground/80";
const actionButton = "h-8 text-xs gap-1";
const actionIcon = "h-3.5 w-3.5";

function homePathVar(): string {
  if (typeof navigator !== "undefined" && navigator.platform.toLowerCase().startsWith("win")) {
    return "%HOME%";
  }
  return "$HOME";
}

function clientConfigPath(relativePath: string): string {
  const sep = homePathVar() === "%HOME%" ? "\\" : "/";
  return `${homePathVar()}${sep}${relativePath.replace(/\//g, sep)}`;
}

function CopyPathButton({ path }: { path: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-7 w-7 p-0 shrink-0"
      onClick={() => void copy()}
      title={t("clientConfig.copyPath")}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-green-600 dark:text-green-500" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
    </Button>
  );
}

function formatBundleList(versions: string[], notInstalledLabel: string): string {
  return versions.length > 0 ? versions.join(", ") : notInstalledLabel;
}

function formatCliVersionText(
  info: ClaudeCliVersionInfo | undefined,
  t: (key: string) => string
): string {
  if (!info) {
    return "—";
  }
  switch (info.status) {
    case "ok":
      return info.version ?? "—";
    case "disabled":
      return t("clientConfig.version.cliDisabled");
    default:
      return t("clientConfig.version.cliNotDetected");
  }
}

function ClaudeDesktopBundleInfo({
  bundles,
  t,
}: {
  bundles: ClaudeDesktopBundleVersions | undefined;
  t: (key: string) => string;
}) {
  const notInstalled = t("clientConfig.version.notInstalled");
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground min-w-0">
      <span className="font-medium text-foreground/90 shrink-0">
        {t("clientConfig.version.desktopBundles")}
      </span>
      <span className="text-border/80 hidden sm:inline" aria-hidden>
        ·
      </span>
      <span className="shrink-0">
        {t("clientConfig.version.native")}{" "}
        <span className={monoValue}>{formatBundleList(bundles?.native ?? [], notInstalled)}</span>
      </span>
      <span className="text-border/80" aria-hidden>
        ·
      </span>
      <span className="shrink-0">
        {t("clientConfig.version.vm")}{" "}
        <span className={monoValue}>{formatBundleList(bundles?.vm ?? [], notInstalled)}</span>
      </span>
    </div>
  );
}

function ClaudeCliVersionInfoRow({
  info,
  t,
  onRefresh,
  refreshing,
}: {
  info: ClaudeCliVersionInfo | undefined;
  t: (key: string) => string;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
      <span className="shrink-0">{t("clientConfig.version.cliVersion")}</span>
      <span className={`${monoValue} truncate min-w-0`} title={formatCliVersionText(info, t)}>
        {formatCliVersionText(info, t)}
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-6 w-6 p-0 shrink-0"
        disabled={refreshing}
        onClick={onRefresh}
        title={t("clientConfig.version.refresh")}
      >
        {refreshing ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <RefreshCw className="h-3 w-3" />
        )}
      </Button>
    </div>
  );
}

function OptionalModelConfigRow({
  title,
  description,
  children,
  buttonLabel,
  buttonDisabled,
  onConfigure,
  warning,
}: {
  title: string;
  description: string;
  children: ReactNode;
  buttonLabel: string;
  buttonDisabled?: boolean;
  onConfigure: () => void;
  warning?: string;
}) {
  return (
    <div className="w-full">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className={sectionTitle}>{title}</p>
          <p className={metaText}>{description}</p>
          {children}
          {warning ? <p className="text-xs text-amber-700 dark:text-amber-400">{warning}</p> : null}
        </div>
        <Button
          type="button"
          size="sm"
          variant={warning ? "default" : "secondary"}
          className={`${actionButton} shrink-0`}
          disabled={buttonDisabled}
          onClick={onConfigure}
        >
          <SlidersHorizontal className={actionIcon} />
          {buttonLabel}
        </Button>
      </div>
    </div>
  );
}

function statusBadge(status: ClientConfigItemStatus, t: (key: string) => string) {
  switch (status) {
    case "ok":
      return (
        <Badge variant="success" className="text-xs px-2 py-0">
          {t("clientConfig.status.ok")}
        </Badge>
      );
    case "missing":
      return (
        <Badge variant="secondary" className="text-xs px-2 py-0">
          {t("clientConfig.status.notSet")}
        </Badge>
      );
    case "wrong_target":
      return (
        <Badge variant="destructive" className="text-xs px-2 py-0">
          {t("clientConfig.status.otherHost")}
        </Badge>
      );
    case "invalid":
      return (
        <Badge variant="destructive" className="text-xs px-2 py-0">
          {t("clientConfig.status.invalidFile")}
        </Badge>
      );
    default:
      return null;
  }
}

function needsOverwriteBeforeApply(item: ClientConfigItem): boolean {
  return item.status === "wrong_target" || item.status === "invalid";
}

/** Only true when API reports full CCRelay template applied (no missing fields). */
function isClientConfigUpToDate(item: ClientConfigItem | null | undefined): boolean {
  return item?.status === "ok";
}

function ClientConfigSection({
  icon,
  title,
  status,
  filePath,
  invalidMessage,
  actions,
  metaBanner,
  children,
}: {
  icon: ReactNode;
  title: string;
  status?: ClientConfigItemStatus;
  filePath: string;
  invalidMessage?: string;
  actions: ReactNode;
  metaBanner?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const hasMeta = Boolean(metaBanner || children);

  return (
    <div className="rounded-md border border-border/60 p-3.5">
      <div className="flex gap-2.5">
        <div className="shrink-0 mt-1 text-muted-foreground">{icon}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span className={sectionTitle}>{title}</span>
              {status !== undefined && statusBadge(status, t)}
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-1.5">{actions}</div>
          </div>
          <div className="mt-1.5 flex items-center gap-1 min-w-0">
            <p
              className="text-xs text-muted-foreground font-mono truncate min-w-0 flex-1"
              title={filePath}
            >
              {filePath}
            </p>
            <CopyPathButton path={filePath} />
          </div>
          {invalidMessage && (
            <p className="text-xs text-amber-600 dark:text-amber-500 mt-1">{invalidMessage}</p>
          )}
          {hasMeta ? (
            <div className="mt-3 pt-3 border-t border-border/50 space-y-3">
              {metaBanner ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                  {metaBanner}
                </div>
              ) : null}
              {children ? <div className="min-w-0 space-y-3">{children}</div> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const CODEX_PROTOCOL_OPTIONS = ["anthropic", "openai", "openai_chat", "openai_responses"] as const;

function isCodexProtocol(value: string): value is (typeof CODEX_PROTOCOL_OPTIONS)[number] {
  return (CODEX_PROTOCOL_OPTIONS as readonly string[]).includes(value);
}

const CLAUDE_MODEL_FAMILIES = [
  {
    id: "fable",
    modelKey: "fable",
    descriptionKey: "fableDescription",
    capabilitiesKey: "fableCapabilities",
  },
  {
    id: "opus",
    modelKey: "opus",
    descriptionKey: "opusDescription",
    capabilitiesKey: "opusCapabilities",
  },
  {
    id: "sonnet",
    modelKey: "sonnet",
    descriptionKey: "sonnetDescription",
    capabilitiesKey: "sonnetCapabilities",
  },
  {
    id: "haiku",
    modelKey: "haiku",
    descriptionKey: "haikuDescription",
    capabilitiesKey: "haikuCapabilities",
  },
] as const;

type ClaudeModelForm = Required<ClaudeDefaultModels>;

function emptyClaudeModelForm(): ClaudeModelForm {
  return {
    fable: "",
    opus: "",
    sonnet: "",
    haiku: "",
    fableDescription: "",
    opusDescription: "",
    sonnetDescription: "",
    haikuDescription: "",
    fableCapabilities: "",
    opusCapabilities: "",
    sonnetCapabilities: "",
    haikuCapabilities: "",
  };
}

function claudeModelFormFromData(
  models: ClaudeDefaultModels | undefined,
  defaults: ClaudeCodeDefaultModels
): ClaudeModelForm {
  return {
    ...emptyClaudeModelForm(),
    fable: models?.fable ?? defaults.fable,
    opus: models?.opus ?? defaults.opus,
    sonnet: models?.sonnet ?? defaults.sonnet,
    haiku: models?.haiku ?? defaults.haiku,
    fableDescription: models?.fableDescription ?? "",
    opusDescription: models?.opusDescription ?? "",
    sonnetDescription: models?.sonnetDescription ?? "",
    haikuDescription: models?.haikuDescription ?? "",
    fableCapabilities: models?.fableCapabilities ?? "",
    opusCapabilities: models?.opusCapabilities ?? "",
    sonnetCapabilities: models?.sonnetCapabilities ?? "",
    haikuCapabilities: models?.haikuCapabilities ?? "",
  };
}

function parseCapabilities(value: string): ClaudeCodeModelCapability[] {
  const selected = new Set(
    value
      .split(",")
      .map(part => part.trim())
      .filter(Boolean)
  );
  return CLAUDE_CODE_MODEL_CAPABILITIES.filter(cap => selected.has(cap));
}

function claudeModelsConfigured(models?: ClaudeDefaultModels): boolean {
  if (!models) {
    return false;
  }
  return CLAUDE_MODEL_FAMILIES.some(
    family =>
      Boolean(models[family.modelKey]) ||
      Boolean(models[family.descriptionKey]) ||
      Boolean(models[family.capabilitiesKey])
  );
}

export default function ClientConfigStatus() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingTarget, setPendingTarget] = useState<
    "claudeCode" | "codex" | "claudeDesktop" | null
  >(null);
  const [applyingTo, setApplyingTo] = useState<"claudeCode" | "codex" | "claudeDesktop" | null>(
    null
  );
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [claudeModelTab, setClaudeModelTab] =
    useState<(typeof CLAUDE_MODEL_FAMILIES)[number]["id"]>("fable");
  const [claudeModelForm, setClaudeModelForm] = useState<ClaudeModelForm>(emptyClaudeModelForm);
  const [codexModelModalOpen, setCodexModelModalOpen] = useState(false);
  const [codexModalMode, setCodexModalMode] = useState<"apply" | "configure">("apply");
  const [codexModel, setCodexModel] = useState("");
  const [pendingCodexModel, setPendingCodexModel] = useState<string | undefined>(undefined);
  const [visionAll, setVisionAll] = useState(true);
  const [visionIds, setVisionIds] = useState<string[]>([]);
  const [settingsTab, setSettingsTab] = useState<"vision" | "exclude">("vision");
  const [excludeProtocols, setExcludeProtocols] = useState<
    Array<"anthropic" | "openai" | "openai_chat" | "openai_responses">
  >([]);
  const [excludeModelIds, setExcludeModelIds] = useState<string[]>([]);
  const [primaryModel, setPrimaryModel] = useState("");
  const [pendingPrimaryModel, setPendingPrimaryModel] = useState<string | undefined>(undefined);
  const [pendingVision, setPendingVision] = useState<
    { all: boolean; modelIds: string[] } | undefined
  >(undefined);
  const [pendingExclude, setPendingExclude] = useState<
    | {
        protocols: Array<"anthropic" | "openai" | "openai_chat" | "openai_responses">;
        modelIds: string[];
      }
    | undefined
  >(undefined);
  const [restoreTarget, setRestoreTarget] = useState<
    "claudeCode" | "codex" | "claudeDesktop" | null
  >(null);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [selectedApiKeyId, setSelectedApiKeyId] = useState("");
  const [apiKeySelectHint, setApiKeySelectHint] = useState(false);
  const [writingApiKeyTo, setWritingApiKeyTo] = useState<
    "claudeCode" | "codex" | "claudeDesktop" | "all" | null
  >(null);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["clientConfig"],
    queryFn: () => api.getClientConfig(),
    refetchInterval: 60_000,
  });

  const apiKeysEnabled = data?.apiKeysEnabled === true;
  const enabledApiKeys = (data?.apiKeys ?? []).filter(k => k.enabled);
  const effectiveApiKeyId =
    selectedApiKeyId && enabledApiKeys.some(key => key.id === selectedApiKeyId)
      ? selectedApiKeyId
      : enabledApiKeys.length === 1
        ? enabledApiKeys[0].id
        : "";

  const { data: settingsConfig } = useQuery({
    queryKey: ["config"],
    queryFn: () => api.getConfig(),
  });

  const detectionEnabled = settingsConfig?.clientVersionDetection?.enabled !== false;
  const suggestedClaudeModels = claudeCodeDefaultModelsForVersion(
    data?.claudeCli?.status === "ok" ? data.claudeCli.version : undefined
  );

  const detectionToggleMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      api.patchConfig({ section: "clientVersionDetection", data: { enabled } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["config"] });
      void queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
    },
  });

  const applyMutation = useMutation({
    mutationFn: (args: {
      target: "claudeCode" | "codex" | "claudeDesktop";
      overwrite: boolean;
      model?: string;
      codexVision?: { all: boolean; modelIds: string[] };
      codexExclude?: {
        protocols: Array<"anthropic" | "openai" | "openai_chat" | "openai_responses">;
        modelIds: string[];
      };
      codexPrimaryModel?: string;
      apiKeyId?: string;
    }) => api.applyClientConfig(args),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
      setConfirmOpen(false);
      setPendingTarget(null);
    },
    onSettled: () => {
      setApplyingTo(null);
    },
  });

  const modelsMutation = useMutation({
    mutationFn: (m: ClaudeDefaultModels) =>
      api.applyClientConfig({
        target: "claudeCode",
        patchClaudeModelsOnly: true,
        claudeDefaultModels: m,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
      setModelModalOpen(false);
    },
  });

  const codexModelPatchMutation = useMutation({
    mutationFn: (args: {
      model: string;
      codexVision: { all: boolean; modelIds: string[] };
      codexExclude: {
        protocols: Array<"anthropic" | "openai" | "openai_chat" | "openai_responses">;
        modelIds: string[];
      };
      codexPrimaryModel: string;
    }) =>
      api.applyClientConfig({
        target: "codex",
        patchCodexModelOnly: true,
        model: args.model,
        codexVision: args.codexVision,
        codexExclude: args.codexExclude,
        codexPrimaryModel: args.codexPrimaryModel,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
      setCodexModelModalOpen(false);
    },
  });

  const writeApiKeyMutation = useMutation({
    mutationFn: async (args: {
      targets: Array<"claudeCode" | "codex" | "claudeDesktop">;
      apiKeyId: string;
    }) => {
      for (const target of args.targets) {
        await api.applyClientConfig({
          target,
          patchApiKeyOnly: true,
          apiKeyId: args.apiKeyId,
        });
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
    },
    onSettled: () => {
      setWritingApiKeyTo(null);
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (target: "claudeCode" | "codex" | "claudeDesktop") =>
      api.applyClientConfig({ target, restore: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
      setRestoreConfirmOpen(false);
      setRestoreTarget(null);
    },
    onSettled: () => {
      setApplyingTo(null);
    },
  });

  const runApply = (
    target: "claudeCode" | "codex" | "claudeDesktop",
    overwrite: boolean,
    model?: string,
    codexVision?: { all: boolean; modelIds: string[] },
    codexExclude?: {
      protocols: Array<"anthropic" | "openai" | "openai_chat" | "openai_responses">;
      modelIds: string[];
    },
    codexPrimaryModel?: string
  ) => {
    setApplyingTo(target);
    applyMutation.mutate({
      target,
      overwrite,
      ...(model ? { model } : {}),
      ...(codexVision ? { codexVision } : {}),
      ...(codexExclude ? { codexExclude } : {}),
      ...(codexPrimaryModel !== undefined ? { codexPrimaryModel } : {}),
      ...(data?.apiKeysEnabled && effectiveApiKeyId ? { apiKeyId: effectiveApiKeyId } : {}),
    });
  };

  const visionPayload = () => ({
    all: visionAll,
    modelIds: visionAll ? [] : visionIds,
  });

  const excludePayload = () => ({
    protocols: excludeProtocols,
    modelIds: excludeModelIds,
  });

  const loadVisionDraft = () => {
    setVisionAll(data?.codexVision?.all !== false);
    setVisionIds(data?.codexVision?.modelIds ?? []);
    setExcludeProtocols(data?.codexExclude?.protocols ?? []);
    setExcludeModelIds(data?.codexExclude?.modelIds ?? []);
    setPrimaryModel(data?.codexPrimaryModel ?? "");
  };

  const modelIsExcluded = (model: { id: string; protocol?: string }) =>
    excludeModelIds.includes(model.id) ||
    (model.protocol !== undefined &&
      isCodexProtocol(model.protocol) &&
      excludeProtocols.includes(model.protocol));

  const catalogModels = (data?.codexAvailableModels ?? []).filter(model => !modelIsExcluded(model));

  const draftModelIsVision = (id: string) => visionAll || visionIds.includes(id);

  const submitCodexModal = () => {
    const effectiveModel = codexModel.trim() || CODEX_DEFAULT_MODEL;
    const vision = visionPayload();
    const exclude = excludePayload();
    const primary = catalogModels.some(m => m.id === primaryModel) ? primaryModel : "";
    if (codexModalMode === "configure") {
      codexModelPatchMutation.mutate({
        model: effectiveModel,
        codexVision: vision,
        codexExclude: exclude,
        codexPrimaryModel: primary,
      });
      return;
    }
    if (!requireSelectedApiKey()) {
      return;
    }
    const codexItem = data?.codex;
    setCodexModelModalOpen(false);
    if (codexItem && needsOverwriteBeforeApply(codexItem)) {
      setPendingCodexModel(effectiveModel);
      setPendingVision(vision);
      setPendingExclude(exclude);
      setPendingPrimaryModel(primary);
      setPendingTarget("codex");
      setConfirmOpen(true);
      return;
    }
    runApply("codex", false, effectiveModel, vision, exclude, primary);
  };

  const promptSelectApiKey = () => {
    setApiKeySelectHint(true);
    document.getElementById(CLIENT_API_KEY_SECTION_ID)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const requireSelectedApiKey = (): boolean => {
    if (!apiKeysEnabled) {
      return true;
    }
    if (effectiveApiKeyId) {
      setApiKeySelectHint(false);
      return true;
    }
    promptSelectApiKey();
    return false;
  };

  const onConfigureClick = (target: "claudeCode" | "codex" | "claudeDesktop") => {
    if (!requireSelectedApiKey()) {
      return;
    }
    const item =
      target === "claudeCode"
        ? data?.claudeCode
        : target === "codex"
          ? data?.codex
          : data?.claudeDesktop;
    if (!item) {
      return;
    }
    if (isClientConfigUpToDate(item)) {
      return;
    }
    if (target === "codex") {
      setCodexModalMode("apply");
      setCodexModel("");
      loadVisionDraft();
      setCodexModelModalOpen(true);
      return;
    }
    if (needsOverwriteBeforeApply(item)) {
      setPendingTarget(target);
      setConfirmOpen(true);
      return;
    }
    runApply(target, false);
  };

  const onConfirmOverwrite = () => {
    if (!requireSelectedApiKey()) {
      return;
    }
    if (pendingTarget) {
      const model = pendingTarget === "codex" ? pendingCodexModel : undefined;
      const vision = pendingTarget === "codex" ? pendingVision : undefined;
      const exclude = pendingTarget === "codex" ? pendingExclude : undefined;
      const primary = pendingTarget === "codex" ? pendingPrimaryModel : undefined;
      runApply(pendingTarget, true, model, vision, exclude, primary);
    }
  };

  const pendingItem =
    pendingTarget === "claudeCode"
      ? data?.claudeCode
      : pendingTarget === "codex"
        ? data?.codex
        : pendingTarget === "claudeDesktop"
          ? data?.claudeDesktop
          : null;

  const codexModelNeedsUpdate = Boolean(
    data?.codex &&
    data.codex.status !== "invalid" &&
    data.codex.fields?.some(f => f.key === "model" && !f.ok)
  );

  const openCodexModelConfigure = () => {
    setCodexModalMode("configure");
    setCodexModel(data?.codex?.model ?? "");
    loadVisionDraft();
    setCodexModelModalOpen(true);
  };

  const savedModelIsVision = (id: string | undefined) => {
    if (!id || data?.codexVision?.all !== false) {
      return true;
    }
    return data.codexVision.modelIds.includes(id);
  };

  return (
    <>
      <Card className="p-0">
        <CardHeader className="p-4 pb-3 space-y-3">
          {apiKeysEnabled && data && clientApiKeySectionNeeded(data) && (
            <ClientApiKeySection
              data={data}
              selectedApiKeyId={effectiveApiKeyId}
              onSelectApiKeyId={id => {
                setSelectedApiKeyId(id);
                setApiKeySelectHint(false);
              }}
              writingTarget={writingApiKeyTo}
              writeAllPending={writingApiKeyTo === "all"}
              writeError={
                writeApiKeyMutation.isError ? (writeApiKeyMutation.error as Error).message : null
              }
              selectHint={apiKeySelectHint}
              onWrite={target => {
                if (!requireSelectedApiKey()) {
                  return;
                }
                setWritingApiKeyTo(target);
                writeApiKeyMutation.mutate({ targets: [target], apiKeyId: effectiveApiKeyId });
              }}
              onWriteAll={() => {
                if (!requireSelectedApiKey() || !data) {
                  return;
                }
                const targets: Array<"claudeCode" | "codex" | "claudeDesktop"> = [];
                if (
                  data.claudeDesktop?.fields?.some(
                    field => field.key === "inferenceGatewayBaseUrl" && field.ok
                  )
                ) {
                  targets.push("claudeDesktop");
                }
                if (
                  data.claudeCode.fields?.some(
                    field => field.key === "ANTHROPIC_BASE_URL" && field.ok
                  )
                ) {
                  targets.push("claudeCode");
                }
                if (
                  data.codex.fields?.some(
                    field => field.key === "model_providers.ccrelay.base_url" && field.ok
                  )
                ) {
                  targets.push("codex");
                }
                if (targets.length === 0) {
                  return;
                }
                setWritingApiKeyTo("all");
                writeApiKeyMutation.mutate({ targets, apiKeyId: effectiveApiKeyId });
              }}
            />
          )}
          <p className={`${metaText} leading-relaxed`}>
            {t("clientConfig.description", {
              port: data?.port ?? "—",
              claudePath: clientConfigPath(".claude/settings.json"),
              codexPath: clientConfigPath(".codex/config.toml"),
            })}
          </p>
          {codexModelNeedsUpdate && (
            <div
              role="alert"
              className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2 min-w-0">
                <TriangleAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                    {t("clientConfig.codex.model.bannerTitle")}
                  </p>
                  <p className="text-xs text-amber-700/90 dark:text-amber-400/90">
                    {t("clientConfig.codex.model.needsUpdate")}
                    {data?.codex?.model ? (
                      <>
                        {" "}
                        <span className="font-mono">({data.codex.model})</span>
                      </>
                    ) : null}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                className={`${actionButton} shrink-0 bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-amber-950 dark:hover:bg-amber-400`}
                disabled={applyMutation.isPending || codexModelPatchMutation.isPending}
                onClick={openCodexModelConfigure}
              >
                <SlidersHorizontal className={actionIcon} />
                {t("clientConfig.codex.configureModel")}
              </Button>
            </div>
          )}
          <div className="flex items-start gap-2.5">
            <Checkbox
              id="client-version-detection"
              checked={detectionEnabled}
              disabled={detectionToggleMutation.isPending}
              onCheckedChange={checked => {
                detectionToggleMutation.mutate(checked === true);
              }}
            />
            <Label
              htmlFor="client-version-detection"
              className="text-xs font-normal cursor-pointer leading-relaxed"
            >
              {t("clientConfig.version.detectionToggle")}
              <span className="text-muted-foreground font-normal">
                {" "}
                {t("clientConfig.version.detectionToggleHint")}
              </span>
            </Label>
          </div>
        </CardHeader>
        <CardContent className="p-4 pt-0 space-y-3">
          {isLoading ? (
            <div className="h-16 animate-pulse bg-muted rounded" />
          ) : (
            <>
              {data?.claudeDesktop && (
                <ClientConfigSection
                  icon={<Monitor className="h-4 w-4" />}
                  title={t("clientConfig.claudeDesktop.name")}
                  status={data.claudeDesktop.status}
                  filePath={data.claudeDesktop.filePath}
                  invalidMessage={
                    data.claudeDesktop.status === "invalid" ? data.claudeDesktop.message : undefined
                  }
                  actions={
                    <>
                      {isClientConfigUpToDate(data.claudeDesktop) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className={`${actionButton} text-muted-foreground hover:text-destructive`}
                          disabled={restoreMutation.isPending}
                          onClick={() => {
                            setRestoreTarget("claudeDesktop");
                            setRestoreConfirmOpen(true);
                          }}
                        >
                          {restoreMutation.isPending && applyingTo === "claudeDesktop" ? (
                            <Loader2 className={`${actionIcon} animate-spin`} />
                          ) : (
                            <RotateCcw className={actionIcon} />
                          )}
                          <span className="hidden sm:inline">
                            {t("clientConfig.claudeDesktop.restore")}
                          </span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant={isClientConfigUpToDate(data.claudeDesktop) ? "outline" : "default"}
                        className={`${actionButton} min-w-[7rem]`}
                        disabled={
                          isClientConfigUpToDate(data.claudeDesktop) || applyMutation.isPending
                        }
                        onClick={() => onConfigureClick("claudeDesktop")}
                      >
                        {applyMutation.isPending && applyingTo === "claudeDesktop" ? (
                          <Loader2 className={`${actionIcon} animate-spin`} />
                        ) : isClientConfigUpToDate(data.claudeDesktop) ? (
                          t("clientConfig.claudeDesktop.upToDate")
                        ) : (
                          t("clientConfig.claudeDesktop.apply")
                        )}
                      </Button>
                    </>
                  }
                  metaBanner={<ClaudeDesktopBundleInfo bundles={data.claudeDesktopBundles} t={t} />}
                >
                  <ConfigFieldList fields={data.claudeDesktop.fields ?? []} />
                </ClientConfigSection>
              )}

              {data?.claudeCode && (
                <ClientConfigSection
                  icon={<FileCode2 className="h-4 w-4" />}
                  title={t("clientConfig.claudeCode.name")}
                  status={data.claudeCode.status}
                  filePath={data.claudeCode.filePath}
                  invalidMessage={
                    data.claudeCode.status === "invalid" ? data.claudeCode.message : undefined
                  }
                  actions={
                    <>
                      {isClientConfigUpToDate(data.claudeCode) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className={`${actionButton} text-muted-foreground hover:text-destructive`}
                          disabled={restoreMutation.isPending}
                          onClick={() => {
                            setRestoreTarget("claudeCode");
                            setRestoreConfirmOpen(true);
                          }}
                        >
                          {restoreMutation.isPending && applyingTo === "claudeCode" ? (
                            <Loader2 className={`${actionIcon} animate-spin`} />
                          ) : (
                            <RotateCcw className={actionIcon} />
                          )}
                          <span className="hidden sm:inline">
                            {t("clientConfig.claudeCode.restore")}
                          </span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant={isClientConfigUpToDate(data.claudeCode) ? "outline" : "default"}
                        className={`${actionButton} min-w-[7rem]`}
                        disabled={
                          isClientConfigUpToDate(data.claudeCode) ||
                          applyMutation.isPending ||
                          modelsMutation.isPending
                        }
                        onClick={() => onConfigureClick("claudeCode")}
                      >
                        {applyMutation.isPending && applyingTo === "claudeCode" ? (
                          <Loader2 className={`${actionIcon} animate-spin`} />
                        ) : isClientConfigUpToDate(data.claudeCode) ? (
                          t("clientConfig.claudeCode.upToDate")
                        ) : (
                          t("clientConfig.claudeCode.apply")
                        )}
                      </Button>
                    </>
                  }
                  metaBanner={
                    <ClaudeCliVersionInfoRow
                      info={data.claudeCli}
                      t={t}
                      refreshing={isFetching}
                      onRefresh={() => {
                        void refetch();
                      }}
                    />
                  }
                >
                  <OptionalModelConfigRow
                    title={t("clientConfig.claudeCode.optionalModels.title")}
                    description={t("clientConfig.claudeCode.optionalModels.description")}
                    buttonLabel={t("clientConfig.claudeCode.configureModels")}
                    buttonDisabled={applyMutation.isPending || modelsMutation.isPending}
                    onConfigure={() => {
                      setClaudeModelForm(
                        claudeModelFormFromData(data.claudeDefaultModels, suggestedClaudeModels)
                      );
                      setClaudeModelTab("fable");
                      setModelModalOpen(true);
                    }}
                  >
                    {claudeModelsConfigured(data.claudeDefaultModels) ? (
                      <div className="space-y-1">
                        {CLAUDE_MODEL_FAMILIES.map(family => {
                          const model = data.claudeDefaultModels?.[family.modelKey];
                          const description = data.claudeDefaultModels?.[family.descriptionKey];
                          const capabilities = data.claudeDefaultModels?.[family.capabilitiesKey];
                          if (!model && !description && !capabilities) {
                            return null;
                          }
                          return (
                            <p key={family.id} className={`${monoValue} break-all`}>
                              {t(`clientConfig.modelsModal.${family.id}`)}: {model || "—"}
                              {description ? (
                                <span className="font-sans text-muted-foreground">
                                  {" "}
                                  · {description}
                                </span>
                              ) : null}
                              {capabilities ? (
                                <span className="font-sans text-muted-foreground">
                                  {" "}
                                  · {capabilities}
                                </span>
                              ) : null}
                            </p>
                          );
                        })}
                      </div>
                    ) : (
                      <p className={metaText}>
                        <span className="italic">
                          {t("clientConfig.claudeCode.optionalModels.notSet")}
                        </span>{" "}
                        {t("clientConfig.claudeCode.optionalModels.suggested")}{" "}
                        <span className="font-mono text-foreground/80">
                          {suggestedClaudeModels.fable} · {suggestedClaudeModels.opus} ·{" "}
                          {suggestedClaudeModels.sonnet} · {suggestedClaudeModels.haiku}
                        </span>
                      </p>
                    )}
                  </OptionalModelConfigRow>
                  <ConfigFieldList fields={data.claudeCode.fields ?? []} />
                </ClientConfigSection>
              )}

              {data?.codex && (
                <ClientConfigSection
                  icon={<FileCode2 className="h-4 w-4" />}
                  title={t("clientConfig.codex.name")}
                  status={data.codex.status}
                  filePath={data.codex.filePath}
                  invalidMessage={data.codex.status === "invalid" ? data.codex.message : undefined}
                  actions={
                    <>
                      {isClientConfigUpToDate(data.codex) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className={`${actionButton} text-muted-foreground hover:text-destructive`}
                          disabled={restoreMutation.isPending}
                          onClick={() => {
                            setRestoreTarget("codex");
                            setRestoreConfirmOpen(true);
                          }}
                        >
                          {restoreMutation.isPending && applyingTo === "codex" ? (
                            <Loader2 className={`${actionIcon} animate-spin`} />
                          ) : (
                            <RotateCcw className={actionIcon} />
                          )}
                          <span className="hidden sm:inline">
                            {t("clientConfig.codex.restore")}
                          </span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant={isClientConfigUpToDate(data.codex) ? "outline" : "default"}
                        className={`${actionButton} min-w-[7rem]`}
                        disabled={
                          isClientConfigUpToDate(data.codex) ||
                          applyMutation.isPending ||
                          modelsMutation.isPending ||
                          codexModelPatchMutation.isPending
                        }
                        onClick={() => onConfigureClick("codex")}
                      >
                        {applyMutation.isPending && applyingTo === "codex" ? (
                          <Loader2 className={`${actionIcon} animate-spin`} />
                        ) : isClientConfigUpToDate(data.codex) ? (
                          t("clientConfig.codex.upToDate")
                        ) : (
                          t("clientConfig.codex.apply")
                        )}
                      </Button>
                    </>
                  }
                >
                  <OptionalModelConfigRow
                    title={t("clientConfig.codex.model.label")}
                    description={t("clientConfig.codex.model.description")}
                    buttonLabel={t("clientConfig.codex.configureModel")}
                    buttonDisabled={applyMutation.isPending || codexModelPatchMutation.isPending}
                    warning={
                      codexModelNeedsUpdate ? t("clientConfig.codex.model.needsUpdate") : undefined
                    }
                    onConfigure={openCodexModelConfigure}
                  >
                    {data.codex.model ? (
                      <p className={`${monoValue} flex items-center gap-2`}>
                        <span>{data.codex.model}</span>
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                          {savedModelIsVision(data.codex.model)
                            ? t("clientConfig.codex.model.vision")
                            : t("clientConfig.codex.model.textOnly")}
                        </Badge>
                      </p>
                    ) : (
                      <p className={metaText}>
                        <span className="italic">{t("clientConfig.codex.model.notSet")}</span>{" "}
                        {t("clientConfig.codex.model.default")}{" "}
                        <span className="font-mono text-foreground/80">{CODEX_DEFAULT_MODEL}</span>
                      </p>
                    )}
                  </OptionalModelConfigRow>
                  <ConfigFieldList fields={data.codex.fields ?? []} />
                  <p className={`${metaText} pt-1`}>{t("clientConfig.codex.restartHint")}</p>
                </ClientConfigSection>
              )}

              {applyMutation.isError && (
                <p className="text-xs text-destructive">{(applyMutation.error as Error).message}</p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={restoreConfirmOpen}
        onOpenChange={o => {
          setRestoreConfirmOpen(o);
          if (!o) setRestoreTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("clientConfig.dialog.restore.title", {
                name:
                  restoreTarget === "codex"
                    ? t("clientConfig.codex.name")
                    : restoreTarget === "claudeDesktop"
                      ? t("clientConfig.claudeDesktop.name")
                      : t("clientConfig.claudeCode.name"),
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {restoreTarget === "codex"
                ? t("clientConfig.dialog.restore.codexDescription")
                : restoreTarget === "claudeDesktop"
                  ? t("clientConfig.dialog.restore.claudeDesktopDescription")
                  : t("clientConfig.dialog.restore.claudeDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={e => {
                e.preventDefault();
                if (restoreTarget) {
                  setApplyingTo(restoreTarget);
                  restoreMutation.mutate(restoreTarget);
                }
              }}
            >
              {restoreMutation.isPending ? (
                <Loader2 className={`${actionIcon} animate-spin`} />
              ) : (
                t("clientConfig.dialog.restore.action")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmOpen}
        onOpenChange={o => {
          setConfirmOpen(o);
          if (!o) {
            setPendingTarget(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingTarget === "codex"
                ? t("clientConfig.dialog.replaceCodex.title")
                : pendingTarget === "claudeDesktop"
                  ? t("clientConfig.dialog.replaceClaudeDesktop.title")
                  : t("clientConfig.dialog.overwrite.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingTarget === "codex" ? (
                <>
                  Your <span className="font-mono">~/.codex/config.toml</span> points to another API
                  ({pendingItem?.currentValue ?? "unknown"}). Applying will{" "}
                  <strong>replace the file</strong> with the CCRelay template (model{" "}
                  <span className="font-mono">{pendingCodexModel || CODEX_DEFAULT_MODEL}</span>,
                  provider <span className="font-mono">ccrelay</span>).
                </>
              ) : pendingTarget === "claudeDesktop" ? (
                <>
                  Your Claude Desktop config points to{" "}
                  <span className="font-mono">{pendingItem?.currentValue ?? "another URL"}</span>.
                  Applying will merge CCRelay settings into the Claude-3p config directory.
                  {pendingItem?.status === "invalid" && (
                    <> {t("clientConfig.dialog.overwrite.invalidJson")}</>
                  )}
                </>
              ) : (
                <>
                  Your <span className="font-mono">settings.json</span> is missing CCRelay or points
                  to {pendingItem?.currentValue ?? "another URL"}. Applying will merge recommended{" "}
                  <span className="font-mono">env</span> keys (including{" "}
                  <span className="font-mono">ANTHROPIC_BASE_URL</span> →{" "}
                  {data?.expectedAnthropicBase ?? "this server"}).
                  {pendingItem?.status === "invalid" && (
                    <> {t("clientConfig.dialog.overwrite.invalidJson")}</>
                  )}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={e => {
                e.preventDefault();
                onConfirmOverwrite();
              }}
            >
              {applyMutation.isPending ? (
                <Loader2 className={`${actionIcon} animate-spin`} />
              ) : (
                t("clientConfig.dialog.overwrite.action")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {codexModelModalOpen && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <Card className="w-full max-w-md flex flex-col max-h-[85vh]">
            <CardHeader className="border-b p-3 flex-shrink-0">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm">{t("clientConfig.codexModelModal.title")}</CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0"
                  onClick={() => setCodexModelModalOpen(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <p className={`${metaText} pt-1`}>{t("clientConfig.codexModelModal.description")}</p>
            </CardHeader>
            <CardContent className="p-4 space-y-3 overflow-y-auto">
              {catalogModels.length > 0 && (
                <div className="space-y-1">
                  <Label className="text-xs font-medium">
                    {t("clientConfig.codexModelModal.pickFromProvider")}
                  </Label>
                  <select
                    className="flex h-8 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                    value={catalogModels.some(m => m.id === codexModel) ? codexModel : ""}
                    onChange={e => {
                      if (e.target.value) {
                        setCodexModel(e.target.value);
                      }
                    }}
                  >
                    <option value="">{t("clientConfig.codexModelModal.orType")}</option>
                    {catalogModels.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.displayName !== m.id ? `${m.displayName} (${m.id})` : m.id}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  {t("clientConfig.codexModelModal.label")}
                </Label>
                <Input
                  type="text"
                  list="ccrelay-codex-available-models"
                  className="h-8 font-mono text-xs"
                  value={codexModel}
                  onChange={e => setCodexModel(e.target.value)}
                  placeholder={CODEX_DEFAULT_MODEL}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      submitCodexModal();
                    }
                  }}
                />
                {codexModel.trim() !== "" && (
                  <p className="text-xs text-muted-foreground">
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0 mr-1.5">
                      {draftModelIsVision(codexModel.trim())
                        ? t("clientConfig.codex.model.vision")
                        : t("clientConfig.codex.model.textOnly")}
                    </Badge>
                    {codexModel.trim()}
                  </p>
                )}
                {catalogModels.length > 0 && (
                  <datalist id="ccrelay-codex-available-models">
                    {catalogModels.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.displayName}
                      </option>
                    ))}
                  </datalist>
                )}
              </div>
              {catalogModels.length > 0 && (
                <div className="space-y-1">
                  <Label htmlFor="codex-primary-model" className="text-xs font-medium">
                    {t("clientConfig.codexModelModal.primaryModel")}
                  </Label>
                  <select
                    id="codex-primary-model"
                    className="flex h-8 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                    value={catalogModels.some(m => m.id === primaryModel) ? primaryModel : ""}
                    onChange={e => setPrimaryModel(e.target.value)}
                  >
                    <option value="">
                      {t("clientConfig.codexModelModal.primaryModelDefault")}
                    </option>
                    {catalogModels.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.displayName !== m.id ? `${m.displayName} (${m.id})` : m.id}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    {t("clientConfig.codexModelModal.primaryModelHint")}
                  </p>
                </div>
              )}
              <div className="space-y-2 rounded-md border border-border p-2.5">
                <div role="tablist" className="flex gap-1 rounded-md bg-muted p-0.5">
                  {(["vision", "exclude"] as const).map(tab => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={settingsTab === tab}
                      className={`flex-1 rounded-sm px-2 py-1 text-xs ${
                        settingsTab === tab
                          ? "bg-background text-foreground shadow-sm"
                          : "text-muted-foreground"
                      }`}
                      onClick={() => setSettingsTab(tab)}
                    >
                      {t(`clientConfig.codex.${tab}.tab`)}
                    </button>
                  ))}
                </div>
                {settingsTab === "vision" ? (
                  <>
                    <div className="flex items-start gap-2">
                      <Checkbox
                        id="codex-vision-all"
                        checked={visionAll}
                        onCheckedChange={checked => setVisionAll(checked === true)}
                      />
                      <Label
                        htmlFor="codex-vision-all"
                        className="text-xs font-medium leading-snug"
                      >
                        {t("clientConfig.codex.vision.all")}
                      </Label>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("clientConfig.codex.vision.allHint")}
                    </p>
                    {!visionAll && catalogModels.length > 0 && (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                        <p className="text-xs font-medium">{t("clientConfig.codex.vision.pick")}</p>
                        {catalogModels.map((m, index) => (
                          <div key={m.id} className="flex items-start gap-2">
                            <Checkbox
                              id={`codex-vision-${index}`}
                              checked={visionIds.includes(m.id)}
                              onCheckedChange={checked => {
                                setVisionIds(prev =>
                                  checked === true
                                    ? prev.includes(m.id)
                                      ? prev
                                      : [...prev, m.id]
                                    : prev.filter(id => id !== m.id)
                                );
                              }}
                            />
                            <Label
                              htmlFor={`codex-vision-${index}`}
                              className="text-xs font-mono leading-snug"
                            >
                              {m.displayName !== m.id ? `${m.displayName} (${m.id})` : m.id}
                            </Label>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-xs text-muted-foreground">
                      {t("clientConfig.codex.exclude.hint")}
                    </p>
                    <p className="text-xs font-medium">
                      {t("clientConfig.codex.exclude.protocols")}
                    </p>
                    <div className="space-y-1.5">
                      {CODEX_PROTOCOL_OPTIONS.map(protocol => (
                        <div key={protocol} className="flex items-start gap-2">
                          <Checkbox
                            id={`codex-exclude-${protocol}`}
                            checked={excludeProtocols.includes(protocol)}
                            onCheckedChange={checked => {
                              setExcludeProtocols(prev =>
                                checked === true
                                  ? prev.includes(protocol)
                                    ? prev
                                    : [...prev, protocol]
                                  : prev.filter(item => item !== protocol)
                              );
                            }}
                          />
                          <Label
                            htmlFor={`codex-exclude-${protocol}`}
                            className="text-xs leading-snug"
                          >
                            {t(`clientConfig.codex.exclude.${protocol}`)}
                          </Label>
                        </div>
                      ))}
                    </div>
                    {(data?.codexAvailableModels?.length ?? 0) > 0 && (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                        <p className="text-xs font-medium">
                          {t("clientConfig.codex.exclude.models")}
                        </p>
                        {data?.codexAvailableModels?.map((m, index) => (
                          <div key={m.id} className="flex items-start gap-2">
                            <Checkbox
                              id={`codex-exclude-model-${index}`}
                              checked={
                                excludeModelIds.includes(m.id) ||
                                (m.protocol !== undefined &&
                                  isCodexProtocol(m.protocol) &&
                                  excludeProtocols.includes(m.protocol))
                              }
                              disabled={
                                m.protocol !== undefined &&
                                isCodexProtocol(m.protocol) &&
                                excludeProtocols.includes(m.protocol)
                              }
                              onCheckedChange={checked => {
                                setExcludeModelIds(prev =>
                                  checked === true
                                    ? prev.includes(m.id)
                                      ? prev
                                      : [...prev, m.id]
                                    : prev.filter(id => id !== m.id)
                                );
                              }}
                            />
                            <Label
                              htmlFor={`codex-exclude-model-${index}`}
                              className="text-xs font-mono leading-snug"
                            >
                              {m.displayName !== m.id ? `${m.displayName} (${m.id})` : m.id}
                            </Label>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
              {applyMutation.isError && (
                <p className="text-xs text-destructive">{(applyMutation.error as Error).message}</p>
              )}
              {codexModelPatchMutation.isError && (
                <p className="text-xs text-destructive">
                  {(codexModelPatchMutation.error as Error).message}
                </p>
              )}
            </CardContent>
            <div className="border-t p-3 flex justify-end">
              <Button
                type="button"
                size="sm"
                className={actionButton}
                disabled={applyMutation.isPending || codexModelPatchMutation.isPending}
                onClick={() => {
                  submitCodexModal();
                }}
              >
                {applyMutation.isPending || codexModelPatchMutation.isPending ? (
                  <Loader2 className={`${actionIcon} animate-spin`} />
                ) : codexModalMode === "configure" ? (
                  t("common.save")
                ) : (
                  t("clientConfig.codexModelModal.saveAndApply")
                )}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {modelModalOpen && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <Card className="flex w-full max-w-xl flex-col">
            <CardHeader className="border-b p-3 flex-shrink-0">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm">{t("clientConfig.modelsModal.title")}</CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0"
                  onClick={() => setModelModalOpen(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <p className={`${metaText} pt-1`}>{t("clientConfig.modelsModal.description")}</p>
            </CardHeader>
            <CardContent className="space-y-3 p-4">
              <Tabs
                value={claudeModelTab}
                onValueChange={value => {
                  if (CLAUDE_MODEL_FAMILIES.some(family => family.id === value)) {
                    setClaudeModelTab(value as (typeof CLAUDE_MODEL_FAMILIES)[number]["id"]);
                  }
                }}
              >
                <TabsList className="w-full">
                  {CLAUDE_MODEL_FAMILIES.map(family => (
                    <TabsTrigger key={family.id} value={family.id}>
                      {t(`clientConfig.modelsModal.${family.id}`)}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {CLAUDE_MODEL_FAMILIES.map(family => {
                  const selectedCaps = parseCapabilities(claudeModelForm[family.capabilitiesKey]);
                  return (
                    <TabsContent key={family.id} value={family.id} className="space-y-2 pt-1">
                      <div className="space-y-1">
                        <Label className="text-xs font-medium">
                          {t("clientConfig.modelsModal.modelId")}
                        </Label>
                        <Input
                          type="text"
                          className="h-8 font-mono text-xs"
                          value={claudeModelForm[family.modelKey]}
                          onChange={e =>
                            setClaudeModelForm(prev => ({
                              ...prev,
                              [family.modelKey]: e.target.value,
                            }))
                          }
                          placeholder={suggestedClaudeModels[family.modelKey]}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-medium">
                          {t("clientConfig.modelsModal.modelDescription")}
                        </Label>
                        <Input
                          type="text"
                          className="h-8 text-xs"
                          value={claudeModelForm[family.descriptionKey]}
                          onChange={e =>
                            setClaudeModelForm(prev => ({
                              ...prev,
                              [family.descriptionKey]: e.target.value,
                            }))
                          }
                          placeholder={t("clientConfig.modelsModal.descriptionPlaceholder")}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs font-medium">
                          {t("clientConfig.modelsModal.capabilities")}
                        </Label>
                        <p className={metaText}>{t("clientConfig.modelsModal.capabilitiesHint")}</p>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {CLAUDE_CODE_MODEL_CAPABILITIES.map(cap => {
                            const checked = selectedCaps.includes(cap);
                            const checkboxId = `claude-model-${family.id}-${cap}`;
                            return (
                              <div key={cap} className="flex items-center gap-2">
                                <Checkbox
                                  id={checkboxId}
                                  checked={checked}
                                  onCheckedChange={next => {
                                    const nextCaps =
                                      next === true
                                        ? [...selectedCaps, cap]
                                        : selectedCaps.filter(item => item !== cap);
                                    setClaudeModelForm(prev => ({
                                      ...prev,
                                      [family.capabilitiesKey]:
                                        CLAUDE_CODE_MODEL_CAPABILITIES.filter(item =>
                                          nextCaps.includes(item)
                                        ).join(","),
                                    }));
                                  }}
                                />
                                <Label htmlFor={checkboxId} className="text-xs font-normal">
                                  {t(`clientConfig.modelsModal.capability.${cap}`)}
                                </Label>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </TabsContent>
                  );
                })}
              </Tabs>
              {modelsMutation.isError && (
                <p className="text-xs text-destructive">
                  {(modelsMutation.error as Error).message}
                </p>
              )}
            </CardContent>
            <div className="border-t p-3 flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className={actionButton}
                disabled={modelsMutation.isPending}
                onClick={() => {
                  setClaudeModelForm(prev => ({
                    ...prev,
                    fable: suggestedClaudeModels.fable,
                    opus: suggestedClaudeModels.opus,
                    sonnet: suggestedClaudeModels.sonnet,
                    haiku: suggestedClaudeModels.haiku,
                  }));
                }}
              >
                {t("clientConfig.modelsModal.useDefaults")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={actionButton}
                onClick={() => setClaudeModelForm(emptyClaudeModelForm())}
                disabled={modelsMutation.isPending}
              >
                {t("clientConfig.modelsModal.clearFields")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className={actionButton}
                disabled={modelsMutation.isPending}
                onClick={() => modelsMutation.mutate(emptyClaudeModelForm())}
              >
                {t("clientConfig.modelsModal.removeAll")}
              </Button>
              <Button
                type="button"
                size="sm"
                className={actionButton}
                disabled={modelsMutation.isPending}
                onClick={() => modelsMutation.mutate(claudeModelForm)}
              >
                {modelsMutation.isPending ? (
                  <Loader2 className={`${actionIcon} animate-spin`} />
                ) : (
                  t("common.save")
                )}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
