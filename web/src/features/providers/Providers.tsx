import { ModelMatrix } from "@/features/model-meta/ModelMatrix";
import { isGoogleAIPlatform } from "@ccrelay/shared/googleAIPlatform";
import { GlobalModelDialog } from "@/features/model-meta/ModelMeta";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  modelConnection,
  resolveModelCapabilities,
  defaultModelCapabilities,
} from "@ccrelay/model-meta";
import { useEffect, useEffectEvent, useState, useRef, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  Copy,
  Loader2,
  Plus,
  RotateCw,
  Route,
  X,
  Upload,
  Download,
  CheckSquare,
  ListChecks,
  MinusSquare,
  Pencil,
  Trash2,
} from "lucide-react";
import * as yaml from "js-yaml";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { SelectField } from "@/components/select-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { rebuildCoworkModelMap } from "@ccrelay/shared/coworkModelMap";
import type { AliasHashProtocol } from "@ccrelay/shared/aliasHash";
import { api } from "@/api/client";
import type { AddProviderRequest, Provider, ModelMapEntry } from "@/types/api";
import { WizardDialog } from "./wizard/WizardDialog";
import { WizardEndpointTest } from "./wizard/WizardEndpointTest";
import { ProtocolDetectField } from "./ProtocolDetectField";
import { useUpstreamModels } from "./wizard/useUpstreamModels";
import type { TestVariantInput } from "./wizard/useEndpointTest";
import { PlatformRuleField } from "./PlatformRuleField";
import { RuleTestDialog } from "./RuleTestDialog";
import {
  displayedPlatformRule,
  persistPlatformRule,
  ruleAppliesToProtocol,
} from "./platformRuleUi";
import type { PlatformRuleSetting } from "@ccrelay/shared/platformRules";
import { CoworkAliasHelper } from "./CoworkAliasHelper";

function looksLikeMaskedApiKey(apiKey: string | undefined): boolean {
  return typeof apiKey === "string" && apiKey.includes("************");
}
const PROVIDER_PROTOCOL_LABEL: Record<string, { label: string; className: string }> = {
  anthropic: { label: "providers.protocol.anthropic", className: "bg-indigo-500 text-white" },
  openai: { label: "providers.protocol.openai", className: "bg-emerald-600 text-white" },
  openai_chat: { label: "providers.protocol.openaiChat", className: "bg-teal-500 text-white" },
  openai_responses: {
    label: "providers.protocol.openaiResponses",
    className: "bg-cyan-600 text-white",
  },
};

const DEFAULT_FORM: AddProviderRequest = {
  id: "",
  name: "",
  baseUrl: "",
  providerType: "anthropic",
  mode: "inject",
  apiKey: "",
  enabled: true,
  authHeader: undefined,
  modelMap: undefined,
  vlModelMap: undefined,
  headers: undefined,
  modelMappingEnabled: true,
  useCustomModelsList: false,
  customModelsList: undefined,
};

export default function Providers() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [showWizard, setShowWizard] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [coworkHelperOpen, setCoworkHelperOpen] = useState(false);
  const [coworkHelperKey, setCoworkHelperKey] = useState(0);
  const [formData, setFormData] = useState<AddProviderRequest>(DEFAULT_FORM);
  const [matrix, setMatrix] = useState(false);
  const [metaProvider, setMetaProvider] = useState<string>();
  const [editingProvider, setEditingProvider] = useState<Provider | null>(null);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [duplicateSource, setDuplicateSource] = useState<Provider | null>(null);
  const [dupName, setDupName] = useState("");
  const [dupNewId, setDupNewId] = useState("");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [selectMode, setSelectMode] = useState(false);
  const [pendingProviderId, setPendingProviderId] = useState<string | null>(null);
  const [fieldEdit, setFieldEdit] = useState<null | "id" | "apiKey">(null);
  const [fieldEditValue, setFieldEditValue] = useState("");
  const [idChanged, setIdChanged] = useState(false);
  const [apiKeyChanged, setApiKeyChanged] = useState(false);
  const [ruleTestOpen, setRuleTestOpen] = useState(false);
  const [probeModel, setProbeModel] = useState("");
  const [protocolDetectNonce, setProtocolDetectNonce] = useState(0);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  // Raw text states for YAML fields (allow editing invalid YAML temporarily)
  const [modelMapText, setModelMapText] = useState("");
  const [modelMapError, setModelMapError] = useState<string | null>(null);
  const [customModelsText, setCustomModelsText] = useState("");
  // Multi-select state for export
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Debounce timer for YAML validation
  const modelMapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounced YAML validation helper for model map array
  const validateYamlField = useCallback(
    (
      text: string,
      setError: (err: string | null) => void,
      updateFormField: (value: ModelMapEntry[] | null) => void,
      timerRef: { current: ReturnType<typeof setTimeout> | null }
    ) => {
      // Clear previous timer
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      // Set new timer for validation after 500ms
      timerRef.current = setTimeout(() => {
        if (!text.trim()) {
          setError(null);
          updateFormField(null);
          return;
        }
        try {
          const parsed = yaml.load(text);
          // Must be an array of { pattern, model } objects
          if (!Array.isArray(parsed)) {
            setError(t("providers.validation.mustBeYamlArray"));
            return;
          }
          for (const entry of parsed) {
            if (typeof entry !== "object" || !entry.pattern || !entry.model) {
              setError(t("providers.validation.patternModelRequired"));
              return;
            }
          }
          setError(null);
          updateFormField(parsed as ModelMapEntry[]);
        } catch {
          setError(t("providers.validation.invalidYaml"));
        }
      }, 500);
    },
    [t]
  );

  const { data: providersData, isLoading } = useQuery({
    queryKey: ["providers"],
    queryFn: () => api.getProviders(),
  });

  const { data: config } = useQuery({
    queryKey: ["config"],
    queryFn: () => api.getConfig(),
  });

  const srEnabled = config?.smartRouting?.enabled === true;
  const aliasPrefix = config?.smartRouting?.aliasPrefix ?? "claude-";
  const coworkHelperReady = formData.id.trim().length > 0 && Boolean(formData.providerType);

  const endpointTestApiKey = useMemo(() => {
    const key = formData.apiKey ?? "";
    return looksLikeMaskedApiKey(key) ? "" : key;
  }, [formData.apiKey]);

  const endpointTestProviderId = useMemo(() => {
    if (!editingProvider) {
      return undefined;
    }
    if (endpointTestApiKey.trim()) {
      return undefined;
    }
    return editingProvider.id;
  }, [editingProvider, endpointTestApiKey]);

  const probeProviderType = useMemo(() => {
    const pt = formData.providerType;
    if (
      pt === "anthropic" ||
      pt === "openai" ||
      pt === "openai_chat" ||
      pt === "openai_responses"
    ) {
      return pt;
    }
    return "openai" as const;
  }, [formData.providerType]);

  const vertex = isGoogleAIPlatform(formData.baseUrl);
  const upstreamProbeEnabled =
    !vertex &&
    showAddModal &&
    formData.useCustomModelsList !== true &&
    Boolean(formData.baseUrl.trim()) &&
    (Boolean(endpointTestApiKey.trim()) || Boolean(endpointTestProviderId));

  const upstreamModels = useUpstreamModels(
    formData.baseUrl,
    endpointTestApiKey,
    probeProviderType,
    upstreamProbeEnabled,
    endpointTestProviderId
  );

  const customFirstModelId = useMemo(() => {
    const first = customModelsText
      .split("\n")
      .map(l => l.trim())
      .find(l => l.length > 0);
    if (!first) {
      return null;
    }
    const i = first.indexOf(";");
    if (i === -1) {
      return first;
    }
    const id = first.slice(0, i).trim();
    return id.length > 0 ? id : null;
  }, [customModelsText]);

  const testVariants: TestVariantInput[] | null = useMemo(() => {
    if (!showAddModal) {
      return null;
    }
    const pt = formData.providerType;
    if (
      pt !== "anthropic" &&
      pt !== "openai" &&
      pt !== "openai_chat" &&
      pt !== "openai_responses"
    ) {
      return null;
    }
    if (!formData.baseUrl.trim() || !formData.id.trim()) {
      return null;
    }
    const customLines = customModelsText
      .split("\n")
      .map(l => l.trim())
      .filter(l => l.length > 0);
    return [
      {
        ...formData,
        id: formData.id.trim(),
        name: formData.name.trim() || formData.id.trim(),
        baseUrl: formData.baseUrl.trim(),
        apiKey: endpointTestApiKey.trim() || undefined,
        useCustomModelsList: formData.useCustomModelsList === true,
        customModelsList: formData.useCustomModelsList === true ? customLines : undefined,
        openaiCompat:
          pt === "openai" || pt === "openai_chat" || pt === "openai_responses"
            ? formData.openaiCompat === "azure_openai"
              ? "azure_openai"
              : undefined
            : undefined,
        platformRule: persistPlatformRule(
          (formData.platformRule as PlatformRuleSetting | undefined) ?? "auto"
        ),
        singleLeadingSystem:
          pt === "openai" || pt === "openai_chat"
            ? formData.singleLeadingSystem === true
              ? true
              : undefined
            : undefined,
      },
    ];
  }, [showAddModal, formData, customModelsText, endpointTestApiKey]);

  const { data: catalog, isLoading: catalogLoading } = useQuery({
    queryKey: ["smartRoutingCatalog"],
    queryFn: () => api.getSmartRoutingCatalog(),
    refetchInterval: 30_000,
  });

  const { data: usage } = useQuery({
    queryKey: ["stats", "1d"],
    queryFn: () => api.getStats("1d"),
    staleTime: 30000,
  });
  const catalogStats = catalog?.stats;
  const srActiveClass =
    "border-primary shadow-[inset_0_0_0_1px_var(--color-primary),0_0_0_2px_var(--color-primary)] dark:shadow-[inset_0_0_0_1px_var(--color-primary),0_0_0_2px_var(--color-primary)]";

  const enableSmartRoutingMutation = useMutation({
    mutationFn: async () => {
      await api.patchConfig({ section: "smartRouting", data: { enabled: true } });
      await api.refreshSmartRoutingCatalog();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["config"] });
      void queryClient.invalidateQueries({ queryKey: ["providers"] });
      void queryClient.invalidateQueries({ queryKey: ["smartRoutingCatalog"] });
      void queryClient.invalidateQueries({ queryKey: ["status"] });
    },
  });

  const disableSmartRoutingMutation = useMutation({
    mutationFn: async () => {
      await api.patchConfig({ section: "smartRouting", data: { enabled: false } });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["config"] });
      void queryClient.invalidateQueries({ queryKey: ["smartRoutingCatalog"] });
    },
  });

  const switchMutation = useMutation({
    mutationFn: async (providerId: string) => {
      if (config?.smartRouting?.enabled) {
        await api.patchConfig({ section: "smartRouting", data: { enabled: false } });
      }
      await api.switchProvider(providerId);
    },
    onSuccess: () => {
      setPendingProviderId(null);
      queryClient.invalidateQueries({ queryKey: ["status"] });
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      queryClient.invalidateQueries({ queryKey: ["config"] });
      queryClient.invalidateQueries({ queryKey: ["smartRoutingCatalog"] });
      queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
    },
  });

  const addMutation = useMutation({
    mutationFn: (data: AddProviderRequest) => api.addProvider(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
      closeModal();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) {
        await api.deleteProvider(id);
      }
    },
    onSuccess: (_data, ids) => {
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
      setSelectedIds(prev => {
        const next = new Set(prev);
        for (const id of ids) {
          next.delete(id);
        }
        return next;
      });
      setPendingProviderId(prev => (prev && ids.includes(prev) ? null : prev));
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: (data: { sourceId: string; newId: string; name: string }) =>
      api.duplicateProvider(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
      closeDuplicateModal();
    },
  });

  const reloadMutation = useMutation({
    mutationFn: () => api.reloadConfig(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
    },
  });

  const handleSwitch = (providerId: string) => {
    switchMutation.mutate(providerId);
  };

  const openAddModal = () => {
    setShowWizard(true);
  };

  const openLegacyAddModal = () => {
    setEditingProvider(null);
    setFormData(DEFAULT_FORM);
    setModelMapText("");
    setModelMapError(null);
    setCustomModelsText("");
    setShowAddModal(true);
  };

  const resetSensitiveEditState = () => {
    setFieldEdit(null);
    setFieldEditValue("");
    setIdChanged(false);
    setApiKeyChanged(false);
    setSaveConfirmOpen(false);
  };

  const maskApiKeyDisplay = (key: string | undefined): string => {
    if (!key) {
      return t("providers.modal.apiKeyNotSet");
    }
    if (key.length <= 8) {
      return "************";
    }
    return `${key.slice(0, 4)}************${key.slice(-4)}`;
  };

  const openEditModal = (provider: Provider) => {
    resetSensitiveEditState();
    setEditingProvider(provider);
    const modelMap = provider.modelMap;
    setFormData({
      id: provider.id,
      name: provider.name,
      baseUrl: provider.baseUrl || "",
      providerType: provider.providerType,
      mode: provider.mode,
      apiKey: provider.apiKey || "",
      enabled: provider.enabled,
      modelMap,
      vlModelMap: undefined,
      headers: undefined,
      modelMappingEnabled: provider.modelMappingEnabled !== false,
      useCustomModelsList: Boolean(provider.useCustomModelsList),
      customModelsList: provider.customModelsList,
      openaiCompat: provider.openaiCompat,
      platformRule: displayedPlatformRule(provider),
      singleLeadingSystem: provider.singleLeadingSystem === true ? true : undefined,
    });
    setModelMapText(modelMap ? yaml.dump(modelMap, { indent: 2, lineWidth: -1 }) : "");
    setModelMapError(null);
    setCustomModelsText(
      provider.useCustomModelsList && provider.customModelsList?.length
        ? provider.customModelsList.join("\n")
        : ""
    );
    setShowAddModal(true);
  };

  const openLinkedProvider = useEffectEvent((provider: Provider, model: string) => {
    openEditModal(provider);
    setProbeModel(model);
  });
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.split("?")[1]);
    const target = providersData?.providers.find(p => p.id === params.get("edit"));
    if (!target) return;
    window.history.replaceState(null, "", "#providers");
    openLinkedProvider(target, params.get("model") ?? "");
  }, [providersData]);

  const connection = modelConnection(formData);
  const probeModels = Array.from(
    new Set(
      [
        probeModel,
        ...(formData.useCustomModelsList
          ? customModelsText.split("\n").map(l => l.split(";")[0].trim())
          : (upstreamModels.models ?? [])),
        ...(formData.modelMappingEnabled !== false
          ? (formData.modelMap?.map(m => m.model) ?? [])
          : []),
      ].filter(Boolean)
    )
  );
  const restricted =
    connection.wire === "chat"
      ? probeModels.filter(
          model =>
            resolveModelCapabilities(model, connection, defaultModelCapabilities(model))
              .requiresResponses
        )
      : [];
  const limited =
    connection.wire === "chat"
      ? probeModels.filter(
          model =>
            resolveModelCapabilities(model, connection, defaultModelCapabilities(model))
              .noReasoningWithTools
        )
      : [];
  const closeModal = () => {
    setProtocolDetectNonce(0);
    setProbeModel("");
    setShowAddModal(false);
    setEditingProvider(null);
    resetSensitiveEditState();
    setFormData(DEFAULT_FORM);
    setModelMapText("");
    setModelMapError(null);
    setCustomModelsText("");
    setRuleTestOpen(false);
  };

  const openDuplicateModal = (provider: Provider) => {
    setDuplicateSource(provider);
    setDupName(`${provider.name} (copy)`);
    setDupNewId(`${provider.id}_copy`);
    setShowDuplicateModal(true);
  };

  const closeDuplicateModal = () => {
    setShowDuplicateModal(false);
    setDuplicateSource(null);
    setDupName("");
    setDupNewId("");
  };

  const handleDuplicateSubmit = () => {
    if (!duplicateSource) {
      return;
    }
    const name = dupName.trim();
    const newId = dupNewId.trim();
    if (!name || !newId || !/^[a-zA-Z0-9_-]+$/.test(newId)) {
      return;
    }
    duplicateMutation.mutate({
      sourceId: duplicateSource.id,
      newId,
      name,
    });
  };

  const buildSubmitPayload = (): AddProviderRequest | null => {
    if (!formData.id || !formData.name || !formData.baseUrl) {
      return null;
    }
    const customLines = customModelsText
      .split("\n")
      .map(l => l.trim())
      .filter(l => l.length > 0);

    const effectiveId = editingProvider
      ? idChanged
        ? formData.id
        : editingProvider.id
      : formData.id;

    const payload = editingProvider
      ? {
          ...formData,
          id: effectiveId,
          apiKey: apiKeyChanged ? formData.apiKey : undefined,
          enabled: formData.enabled,
        }
      : {
          ...formData,
          enabled: formData.enabled,
        };

    return {
      ...payload,
      ...(vertex ? { authHeader: "x-goog-api-key" } : {}),
      useCustomModelsList: formData.useCustomModelsList === true,
      customModelsList: formData.useCustomModelsList === true ? customLines : undefined,
      modelMap: formData.modelMap ?? [],
      platformRule: (formData.platformRule as PlatformRuleSetting | undefined) ?? "auto",
      singleLeadingSystem:
        (formData.providerType === "openai" || formData.providerType === "openai_chat") &&
        formData.singleLeadingSystem === true,
    };
  };

  const saveProviderMutation = useMutation({
    mutationFn: (data: AddProviderRequest) => api.addProvider(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers"] });
      queryClient.invalidateQueries({ queryKey: ["status"] });
      queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
      closeModal();
    },
  });

  const doSubmit = () => {
    const dataToSubmit = buildSubmitPayload();
    if (!dataToSubmit) {
      return;
    }
    saveProviderMutation.mutate({
      ...dataToSubmit,
      previousId: editingProvider && idChanged ? editingProvider.id : undefined,
    });
  };

  const handleAddSubmit = () => {
    if (!formData.id || !formData.name || !formData.baseUrl) {
      return;
    }
    if (editingProvider && (idChanged || apiKeyChanged)) {
      setSaveConfirmOpen(true);
      return;
    }
    doSubmit();
  };

  const openFieldEdit = (field: "id" | "apiKey") => {
    setFieldEdit(field);
    setFieldEditValue(field === "id" ? formData.id : "");
  };

  const confirmFieldEdit = () => {
    if (!fieldEdit) {
      return;
    }
    if (fieldEdit === "id") {
      updateForm("id", fieldEditValue);
      setIdChanged(Boolean(editingProvider && fieldEditValue !== editingProvider.id));
    } else {
      updateForm("apiKey", fieldEditValue);
      setApiKeyChanged(true);
    }
    setFieldEdit(null);
    setFieldEditValue("");
  };

  const existingProviderIds = new Set((providersData?.providers ?? []).map(p => p.id));

  const fieldEditIdInvalid =
    fieldEdit === "id" &&
    (fieldEditValue.trim() === "" ||
      (existingProviderIds.has(fieldEditValue) && fieldEditValue !== editingProvider?.id));

  const requestDelete = (provider: Provider) => {
    setPendingDeleteIds([provider.id]);
    setDeleteConfirmOpen(true);
  };

  const requestBulkDelete = () => {
    if (selectedIds.size === 0) {
      return;
    }
    setPendingDeleteIds([...selectedIds]);
    setDeleteConfirmOpen(true);
  };

  const confirmDelete = () => {
    if (pendingDeleteIds.length === 0) {
      return;
    }
    deleteMutation.mutate(pendingDeleteIds);
    setDeleteConfirmOpen(false);
    setPendingDeleteIds([]);
  };

  const handleReload = () => {
    reloadMutation.mutate();
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleProviderCardClick = (provider: Provider) => {
    if (selectMode) {
      toggleSelect(provider.id);
      return;
    }
    if (!provider.enabled) {
      openEditModal(provider);
      return;
    }
    setPendingProviderId(prev => (prev === provider.id ? null : provider.id));
  };

  const applyPendingSwitch = () => {
    if (!pendingProviderId) {
      return;
    }
    handleSwitch(pendingProviderId);
  };

  const enterSelectMode = () => {
    setSelectMode(true);
  };

  const cancelSelection = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleExport = async () => {
    if (selectedIds.size === 0) return;
    try {
      const result = await api.exportProviders([...selectedIds]);
      const blob = new Blob(
        [
          JSON.stringify(
            { version: 1, exportedAt: new Date().toISOString(), providers: result.providers },
            null,
            2
          ),
        ],
        { type: "application/json" }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "ccrelay-providers.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // export failed silently
    }
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const providersToImport = Array.isArray(data.providers)
        ? data.providers
        : Array.isArray(data)
          ? data
          : [];
      if (providersToImport.length === 0) return;
      await api.importProviders(providersToImport);
      queryClient.invalidateQueries({ queryKey: ["providers"] });
    } catch {
      // import failed silently
    }
    // Reset file input so the same file can be selected again
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const updateForm = (
    key: keyof AddProviderRequest,
    value: string | boolean | Record<string, string> | ModelMapEntry[] | undefined
  ) => {
    setFormData(prev => ({ ...prev, [key]: value }));
  };

  const handleCoworkHelperApply = useCallback(
    (result: { customModelsList: string[]; modelMap: ModelMapEntry[] }) => {
      if (modelMapTimerRef.current) {
        clearTimeout(modelMapTimerRef.current);
        modelMapTimerRef.current = null;
      }
      setCustomModelsText(result.customModelsList.join("\n"));
      setModelMapText(yaml.dump(result.modelMap, { indent: 2, lineWidth: -1 }));
      setModelMapError(null);
      setFormData(prev => ({
        ...prev,
        useCustomModelsList: true,
        modelMappingEnabled: true,
        modelMap: result.modelMap,
      }));
    },
    []
  );

  const handleRebuildModelMap = useCallback(() => {
    const lines = customModelsText
      .split("\n")
      .map(l => l.trim())
      .filter(l => l.length > 0);
    if (lines.length === 0 || !formData.id.trim()) {
      return;
    }
    const rebuilt = rebuildCoworkModelMap({
      customModelsList: lines,
      existingModelMap: formData.modelMap,
      aliasPrefix,
    });
    if (modelMapTimerRef.current) {
      clearTimeout(modelMapTimerRef.current);
      modelMapTimerRef.current = null;
    }
    setModelMapText(yaml.dump(rebuilt, { indent: 2, lineWidth: -1 }));
    setModelMapError(null);
    setFormData(prev => ({
      ...prev,
      modelMappingEnabled: true,
      modelMap: rebuilt,
    }));
  }, [aliasPrefix, customModelsText, formData.id, formData.modelMap]);

  const providers = (providersData?.providers || []).sort((a, b) => {
    const groupDiff = Number(!a.enabled) - Number(!b.enabled);
    if (groupDiff !== 0) {
      return groupDiff;
    }
    return a.id.localeCompare(b.id, "en", { sensitivity: "base", numeric: true });
  });

  const selectableProviders = providers;
  const isAllSelected =
    selectedIds.size === selectableProviders.length && selectableProviders.length > 0;
  const pendingDeleteProviders = providers.filter(p => pendingDeleteIds.includes(p.id));
  const pendingDeleteSingle =
    pendingDeleteProviders.length === 1 ? pendingDeleteProviders[0] : null;

  const activeProvider = providers.find(p => p.active);
  const pendingProvider = pendingProviderId
    ? providers.find(p => p.id === pendingProviderId)
    : undefined;
  const inUseName = srEnabled
    ? t("nav.smartRouting")
    : activeProvider?.name || activeProvider?.id || t("common.na");
  const pendingName = pendingProvider?.name || pendingProvider?.id;
  const hasPendingSwitch = Boolean(
    pendingProvider?.enabled && (srEnabled || pendingProvider.id !== activeProvider?.id)
  );

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableProviders.map(p => p.id)));
    }
  };

  return (
    <div className="space-y-3">
      {/* Header with actions */}
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight">
            {selectMode
              ? t("providers.selectedCount", { count: selectedIds.size })
              : t("providers.title")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {selectMode ? t("providers.selectModeHint") : t("providers.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {selectMode ? (
            <>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1"
                disabled={selectedIds.size === 0}
                onClick={() => void handleExport()}
              >
                <Download className="h-3 w-3" />
                {t("providers.export")} ({selectedIds.size})
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs gap-1 text-destructive hover:text-destructive"
                disabled={selectedIds.size === 0 || deleteMutation.isPending}
                onClick={requestBulkDelete}
              >
                <Trash2 className="h-3 w-3" />
                {t("common.delete")} ({selectedIds.size})
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs gap-1"
                onClick={toggleSelectAll}
              >
                {isAllSelected ? (
                  <MinusSquare className="h-3 w-3" />
                ) : (
                  <CheckSquare className="h-3 w-3" />
                )}
                {t("providers.selectAll")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs gap-1"
                onClick={cancelSelection}
              >
                <X className="h-3 w-3" />
                {t("providers.doneSelection")}
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0"
                onClick={handleReload}
                disabled={reloadMutation.isPending}
                title={t("providers.reloadConfig")}
              >
                <RotateCw
                  className={`h-3.5 w-3.5 ${reloadMutation.isPending ? "animate-spin" : ""}`}
                />
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => setMatrix(true)}
              >
                {t("diagnostics.matrix")}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={e => void handleImportFile(e)}
              />
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1"
                onClick={handleImportClick}
              >
                <Upload className="h-3 w-3" />
                {t("providers.import")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1"
                onClick={enterSelectMode}
              >
                <ListChecks className="h-3 w-3" />
                {t("providers.select")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs gap-1"
                onClick={openAddModal}
              >
                <Plus className="h-3 w-3" />
                {t("providers.add")}
              </Button>
            </>
          )}
        </div>
      </div>

      <section className="space-y-2">
        <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          {t("providers.section.smartRouting")}
        </h3>
        <Card
          className={`p-0 cursor-pointer transition-colors ${srEnabled ? srActiveClass : "border-border hover:border-primary/50"}`}
          onClick={() => {
            if (!srEnabled && !enableSmartRoutingMutation.isPending) {
              enableSmartRoutingMutation.mutate();
            }
          }}
        >
          <CardHeader className="p-3 pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-xs font-medium flex items-center gap-1.5">
                <Route className="h-3.5 w-3.5" />
                {t("nav.smartRouting")}
              </CardTitle>
              {srEnabled && (
                <Badge variant="secondary" className="text-[10px]">
                  {t("providers.smartRoutingCard.active")}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-3 pt-1 space-y-2">
            {enableSmartRoutingMutation.isPending || catalogLoading ? (
              <div className="h-8 animate-pulse bg-muted rounded" />
            ) : (
              <p className="text-xs text-muted-foreground">
                {srEnabled
                  ? t("providers.smartRoutingCard.summary", {
                      providers: catalogStats?.providerCount ?? 0,
                      models: catalogStats?.modelCount ?? 0,
                    })
                  : t("providers.smartRoutingCard.summaryDisabled", {
                      providers: catalogStats?.providerCount ?? 0,
                      models: catalogStats?.modelCount ?? 0,
                    })}
              </p>
            )}
            {srEnabled && catalogStats?.lastRefreshedAt ? (
              <p className="text-[10px] text-muted-foreground">
                {t("providers.smartRoutingCard.lastRefreshed", {
                  time: new Date(catalogStats.lastRefreshedAt).toLocaleString(),
                })}
              </p>
            ) : null}
            <div className="flex items-center gap-1.5">
              {!srEnabled ? (
                <Button
                  type="button"
                  size="sm"
                  className="h-7 text-xs"
                  disabled={enableSmartRoutingMutation.isPending}
                  onClick={e => {
                    e.stopPropagation();
                    enableSmartRoutingMutation.mutate();
                  }}
                >
                  {enableSmartRoutingMutation.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    t("providers.smartRoutingCard.enable")
                  )}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={disableSmartRoutingMutation.isPending}
                  onClick={e => {
                    e.stopPropagation();
                    disableSmartRoutingMutation.mutate();
                  }}
                >
                  {disableSmartRoutingMutation.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    t("providers.smartRoutingCard.disable")
                  )}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
        {enableSmartRoutingMutation.error ? (
          <p className="text-xs text-destructive">
            {(enableSmartRoutingMutation.error as Error).message}
          </p>
        ) : null}
      </section>

      <section className="space-y-2">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wide shrink-0">
            {t("providers.section.upstream")}
          </h3>
          <div className="flex flex-1 min-w-0 items-center justify-end gap-2">
            <div className="flex-1 min-w-0 min-h-[1.25rem] flex items-center justify-end text-right text-[10px]">
              <span className="text-muted-foreground truncate">
                {t("providers.inUse", { name: inUseName })}
              </span>
              {hasPendingSwitch && pendingName ? (
                <>
                  <span className="text-muted-foreground shrink-0">&nbsp;·&nbsp;</span>
                  <span className="text-amber-600 dark:text-amber-500 truncate">
                    {t("providers.pendingSelect", { name: pendingName })}
                  </span>
                </>
              ) : null}
            </div>
            <Button
              size="sm"
              className="h-7 min-w-[7rem] shrink-0 text-xs"
              disabled={!hasPendingSwitch || switchMutation.isPending}
              onClick={applyPendingSwitch}
            >
              {switchMutation.isPending ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                t("common.apply")
              )}
            </Button>
          </div>
        </div>

        {/* Providers List - Compact grid */}
        <div className="grid min-w-0 gap-2 grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {isLoading ? (
            <>
              <Card className="p-0">
                <CardContent className="p-3">
                  <div className="h-16 animate-pulse bg-muted rounded" />
                </CardContent>
              </Card>
              <Card className="p-0">
                <CardContent className="p-3">
                  <div className="h-16 animate-pulse bg-muted rounded" />
                </CardContent>
              </Card>
            </>
          ) : (
            providers.map(provider => {
              const isActive = !srEnabled && provider.active;
              const health = usage?.health?.[provider.id];
              const isSelected = selectedIds.has(provider.id);
              const isPending = !selectMode && pendingProviderId === provider.id;
              const canPick = !selectMode && provider.enabled;
              const proto = isGoogleAIPlatform(provider.baseUrl)
                ? { label: "wizard.brand.geminiVertex", className: "bg-sky-600 text-white" }
                : PROVIDER_PROTOCOL_LABEL[provider.providerType];
              return (
                <ContextMenu key={provider.id}>
                  <ContextMenuTrigger asChild>
                    <Card
                      title={
                        selectMode
                          ? t("providers.selectProvider", { name: provider.name })
                          : provider.enabled
                            ? t("providers.clickToSelect")
                            : t("providers.clickToEdit")
                      }
                      onClick={() => handleProviderCardClick(provider)}
                      className={`p-0 gap-0 h-full min-w-0 overflow-hidden border group ${isActive ? srActiveClass : isPending ? "border-amber-600/50 bg-amber-600/5" : isSelected ? "border-foreground/30 bg-muted/40" : "border-border"} ${canPick || selectMode || (!selectMode && !provider.enabled) ? "cursor-pointer" : ""} ${canPick && !isPending && !isActive ? "hover:border-primary/50" : ""} ${!provider.enabled ? "opacity-50" : ""}`}
                    >
                      <CardHeader className="p-3 pb-1 overflow-hidden">
                        <div className="flex min-w-0 items-center gap-1">
                          {selectMode ? (
                            <div
                              className="shrink-0"
                              onClick={e => e.stopPropagation()}
                              onKeyDown={e => e.stopPropagation()}
                            >
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => toggleSelect(provider.id)}
                                aria-label={t("providers.selectProvider", {
                                  name: provider.name,
                                })}
                              />
                            </div>
                          ) : null}
                          <CardTitle
                            className="min-w-0 flex-1 truncate text-xs font-medium leading-tight"
                            title={provider.name}
                          >
                            {provider.name}
                          </CardTitle>
                          <div className="flex shrink-0 items-center gap-0.5">
                            {isPending && !isActive ? (
                              <span
                                className="inline-flex shrink-0 items-center whitespace-nowrap px-1.5 py-0.5 text-[9px] font-semibold leading-none text-amber-700 dark:text-amber-400"
                                title={t("providers.pendingSelect", { name: provider.name })}
                              >
                                {t("providers.badgeShort.selected")}
                              </span>
                            ) : null}
                            {provider.modelMap?.length && provider.modelMappingEnabled === false ? (
                              <Badge
                                variant="outline"
                                className="h-auto shrink-0 whitespace-nowrap rounded-none px-1.5 py-0.5 text-[9px] leading-none text-amber-700 dark:text-amber-400 border-amber-600/40"
                                title={t("providers.badge.mappingOff")}
                              >
                                {t("providers.badgeShort.mappingOff")}
                              </Badge>
                            ) : null}
                            {!provider.enabled && (
                              <Badge
                                variant="outline"
                                className="h-auto shrink-0 whitespace-nowrap rounded-none px-1.5 py-0.5 text-[9px] leading-none text-muted-foreground"
                                title={t("providers.badge.disabled")}
                              >
                                {t("providers.badgeShort.disabled")}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="p-3 pt-0 space-y-1 flex-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">{t("providers.card.id")}:</span>
                          <span className="font-mono text-[10px]">{provider.id}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="shrink-0 leading-4 text-muted-foreground">
                            {t("providers.card.protocol")}:
                          </span>
                          {proto ? (
                            <span
                              className={`inline-flex h-4 min-w-0 max-w-[70%] items-center overflow-hidden px-2 text-[10px] font-semibold leading-none ${proto.className}`}
                              title={t(proto.label)}
                            >
                              <span className="truncate">{t(proto.label)}</span>
                            </span>
                          ) : (
                            <span className="inline-flex h-4 items-center px-2 text-[10px] leading-none text-muted-foreground">
                              {t("common.na")}
                            </span>
                          )}
                        </div>
                        {provider.platformRule && provider.platformRule !== "auto" ? (
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="shrink-0 leading-4 text-muted-foreground">
                              {t("providers.platformRule.label")}:
                            </span>
                            <span className="truncate text-[10px]">
                              {t(`providers.platformRule.ids.${provider.platformRule}`)}
                            </span>
                          </div>
                        ) : null}
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="shrink-0 leading-4 text-muted-foreground">
                            {t("providers.card.mode")}:
                          </span>
                          <span className="truncate font-mono text-[10px]">{provider.mode}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">
                            {t("providers.card.baseUrl")}:
                          </span>
                          <span className="font-mono text-[10px] truncate max-w-[140px]">
                            {provider.baseUrl || t("common.na")}
                          </span>
                        </div>
                        <div
                          className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-muted-foreground"
                          title={
                            health?.lastUsed
                              ? new Date(health.lastUsed).toLocaleString()
                              : undefined
                          }
                        >
                          <span>{t("diagnostics.success")}</span>
                          <span className="tabular-nums">
                            {health?.completed
                              ? `${Math.round((health.succeeded * 1000) / health.completed) / 10}% · ${health.completed} · TTFB ${health.avgTtfb ? health.avgTtfb + "ms" : "—"}`
                              : "—"}
                          </span>
                        </div>
                      </CardContent>
                      <div className="mt-auto flex min-h-7 items-center justify-between gap-1 border-t border-border/50 px-3 py-1.5">
                        {isActive ? (
                          <Badge
                            variant="success"
                            className="h-auto rounded-none border-emerald-600 bg-transparent px-1.5 py-0.5 text-[9px] leading-none dark:border-emerald-400"
                            title={t("providers.badge.active")}
                          >
                            {t("providers.badgeShort.active")}
                          </Badge>
                        ) : (
                          <span className="min-w-0 flex-1" />
                        )}
                        {!selectMode && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="ml-auto h-6 shrink-0 px-1.5 text-[10px] opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                            onClick={e => {
                              e.stopPropagation();
                              setMetaProvider(provider.id);
                            }}
                          >
                            {t("modelMeta.title")}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 shrink-0 gap-1 px-1.5 text-[10px] opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                          onClick={e => {
                            e.stopPropagation();
                            openEditModal(provider);
                          }}
                        >
                          <Pencil className="h-2.5 w-2.5" />
                          {t("providers.contextMenu.edit")}
                        </Button>
                      </div>
                    </Card>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    {!isActive && provider.enabled ? (
                      <ContextMenuItem onClick={() => handleSwitch(provider.id)}>
                        {t("providers.contextMenu.use")}
                      </ContextMenuItem>
                    ) : null}
                    <ContextMenuItem onClick={() => openEditModal(provider)}>
                      {t("providers.contextMenu.edit")}
                    </ContextMenuItem>
                    <ContextMenuItem onClick={() => openDuplicateModal(provider)}>
                      {t("providers.contextMenu.duplicate")}
                    </ContextMenuItem>
                    <ContextMenuItem variant="destructive" onClick={() => requestDelete(provider)}>
                      {t("providers.contextMenu.delete")}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              );
            })
          )}
        </div>
      </section>

      {/* Error messages */}
      {switchMutation.error && (
        <p className="text-xs text-destructive text-center">
          {(switchMutation.error as Error).message}
        </p>
      )}
      {(addMutation.error || saveProviderMutation.error) && (
        <p className="text-xs text-destructive text-center">
          {((saveProviderMutation.error ?? addMutation.error) as Error).message}
        </p>
      )}
      {deleteMutation.error && (
        <p className="text-xs text-destructive text-center">
          {(deleteMutation.error as Error).message}
        </p>
      )}
      {duplicateMutation.error && (
        <p className="text-xs text-destructive text-center">
          {(duplicateMutation.error as Error).message}
        </p>
      )}

      {providers.length === 0 && !isLoading && (
        <Card className="p-0">
          <CardContent className="p-6 text-center text-xs text-muted-foreground">
            {t("providers.emptyState")}
          </CardContent>
        </Card>
      )}

      {matrix && (
        <ModelMatrix
          providers={providers}
          entries={catalog?.entries ?? []}
          onClose={() => setMatrix(false)}
        />
      )}
      {metaProvider && (
        <GlobalModelDialog providerId={metaProvider} onClose={() => setMetaProvider(undefined)} />
      )}
      <WizardDialog
        open={showWizard}
        onOpenChange={setShowWizard}
        aliasPrefix={aliasPrefix}
        existingProviderIds={(providersData?.providers ?? []).map(p => p.id)}
        onCustom={() => {
          setShowWizard(false);
          openLegacyAddModal();
        }}
        onComplete={() => {
          void queryClient.invalidateQueries({ queryKey: ["providers"] });
        }}
        addMutation={addMutation}
      />

      {/* Add/Edit Provider Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <Card
            className="w-full max-w-2xl max-h-[90vh] flex flex-col"
            key={editingProvider ? `edit-${editingProvider.id}` : "add-provider"}
          >
            {/* Modal Header */}
            <CardHeader className="border-b p-3 flex-shrink-0">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm">
                  {editingProvider ? t("providers.modal.editTitle") : t("providers.modal.addTitle")}
                </CardTitle>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={closeModal}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </CardHeader>

            {/* Modal Content - Scrollable */}
            <CardContent className="p-4 space-y-3 flex-1 overflow-auto">
              {/* ID and Enabled row */}
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">
                    {t("providers.modal.providerId")} <span className="text-destructive">*</span>
                  </Label>
                  {editingProvider != null ? (
                    <div className="flex gap-2">
                      <Input
                        type="text"
                        className="h-8 flex-1 text-xs bg-muted disabled:opacity-50"
                        value={formData.id}
                        disabled
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 w-8 shrink-0 p-0"
                        title={t("providers.modal.editField")}
                        onClick={() => openFieldEdit("id")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <Input
                      type="text"
                      className="h-8 text-xs"
                      placeholder={t("providers.placeholder.id")}
                      value={formData.id}
                      onChange={e =>
                        updateForm("id", e.target.value.replace(/[^A-Za-z0-9_-]/g, ""))
                      }
                    />
                  )}
                  <p className="text-[10px] text-muted-foreground">
                    {t("providers.modal.providerIdHelp")}
                  </p>
                </div>
                <div className="pt-[26px]">
                  <div className="flex items-center gap-2 h-8">
                    <Checkbox
                      id="enabled"
                      checked={formData.enabled ?? true}
                      onCheckedChange={checked => updateForm("enabled", checked === true)}
                    />
                    <Label htmlFor="enabled" className="text-xs font-normal whitespace-nowrap">
                      {t("providers.modal.enabled")}
                    </Label>
                  </div>
                </div>
              </div>

              {/* Name */}
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  {t("providers.modal.name")} <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="text"
                  className="h-8 text-xs"
                  placeholder={t("providers.placeholder.name")}
                  value={formData.name}
                  onChange={e => updateForm("name", e.target.value)}
                />
              </div>

              {/* Base URL */}
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  {t("providers.modal.baseUrl")} <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="text"
                  className="h-8 text-xs"
                  placeholder={t("providers.placeholder.baseUrl")}
                  value={formData.baseUrl}
                  onChange={e => {
                    const baseUrl = e.target.value;
                    if (isGoogleAIPlatform(baseUrl)) {
                      setFormData(prev => ({
                        ...prev,
                        baseUrl,
                        providerType: "openai_chat",
                        mode: "inject",
                        platformRule: "gemini",
                        useCustomModelsList: true,
                      }));
                    } else updateForm("baseUrl", baseUrl);
                  }}
                />
              </div>

              {/* Type and Mode row */}
              {vertex ? (
                <p className="text-xs text-muted-foreground">{t("wizard.help.vertex")}</p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{t("providers.modal.type")}</label>
                    <SelectField
                      value={formData.providerType}
                      options={[
                        { value: "anthropic", label: t("providers.protocol.anthropic") },
                        { value: "openai", label: t("providers.modal.typeOpenaiFull") },
                        { value: "openai_chat", label: t("providers.modal.typeOpenaiChatOnly") },
                        {
                          value: "openai_responses",
                          label: t("providers.modal.typeOpenaiResponsesOnly"),
                        },
                      ]}
                      onChange={v => {
                        const t = v as "anthropic" | "openai" | "openai_chat" | "openai_responses";
                        setFormData(prev => ({
                          ...prev,
                          providerType: t,
                          ...(t === "anthropic"
                            ? { openaiCompat: undefined, singleLeadingSystem: undefined }
                            : {}),
                          platformRule: ruleAppliesToProtocol(
                            (prev.platformRule as PlatformRuleSetting | undefined) ?? "auto",
                            t
                          )
                            ? prev.platformRule
                            : "auto",
                        }));
                      }}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium">{t("providers.card.mode")}</label>
                    <SelectField
                      value={formData.mode}
                      options={[
                        { value: "passthrough", label: t("providers.modal.modePassthrough") },
                        { value: "inject", label: t("providers.modal.modeInject") },
                      ]}
                      onChange={v => updateForm("mode", v as "passthrough" | "inject")}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              )}

              {!vertex && formData.providerType !== "anthropic" && (
                <div className="space-y-2 rounded-md border p-3 text-xs">
                  {restricted.length > 0 && (
                    <p className="break-words text-amber-700 dark:text-amber-400">
                      <strong className="block break-all">{restricted.join(", ")}</strong>
                      {t("modelMeta.requiresResponses")}
                    </p>
                  )}
                  {limited.length > 0 && (
                    <p className="break-words text-muted-foreground">
                      <strong className="block break-all">{limited.join(", ")}</strong>
                      {t("modelMeta.noReasoning")}
                    </p>
                  )}
                  <div className="flex flex-wrap items-start gap-2">
                    {probeModels.length > 0 && (
                      <select
                        className="h-7 min-w-0 max-w-full rounded-md border bg-background px-2 text-xs sm:max-w-64"
                        aria-label={t("modelMeta.testModel")}
                        value={probeModel || probeModels[0]}
                        onChange={e => setProbeModel(e.target.value)}
                      >
                        {probeModels.map(m => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="min-w-32 flex-1">
                      <ProtocolDetectField
                        providerType={formData.providerType}
                        baseUrl={formData.baseUrl}
                        apiKey={endpointTestApiKey}
                        providerId={endpointTestProviderId}
                        modelId={probeModel || probeModels[0] || null}
                        variant={testVariants?.[0] ?? null}
                        detectNonce={protocolDetectNonce}
                        onSwitch={next =>
                          setFormData(prev => ({
                            ...prev,
                            providerType: next,
                          }))
                        }
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{t("modelMeta.checkHint")}</p>
                </div>
              )}
              {editingProvider && editingProvider.providerType !== formData.providerType ? (
                <p className="text-[10px] text-muted-foreground">
                  {t("providers.protocolDetect.aliasHint")}
                </p>
              ) : null}

              {!vertex && (
                <PlatformRuleField
                  providerType={
                    formData.providerType === "openai" ||
                    formData.providerType === "openai_chat" ||
                    formData.providerType === "openai_responses"
                      ? formData.providerType
                      : "anthropic"
                  }
                  baseUrl={formData.baseUrl}
                  openaiCompat={formData.openaiCompat}
                  value={(formData.platformRule as PlatformRuleSetting | undefined) ?? "auto"}
                  onChange={rule =>
                    setFormData(prev => ({
                      ...prev,
                      platformRule: rule,
                      openaiCompat: undefined,
                    }))
                  }
                  onPickForMe={() => setRuleTestOpen(true)}
                  pickDisabledReason={
                    !formData.baseUrl.trim()
                      ? t("providers.ruleTest.needUrl")
                      : !endpointTestApiKey.trim() && !endpointTestProviderId
                        ? t("providers.ruleTest.needKey")
                        : !(
                              customFirstModelId ||
                              (upstreamModels.models && upstreamModels.models[0])
                            )
                          ? t("providers.ruleTest.needModel")
                          : undefined
                  }
                />
              )}

              {!vertex &&
                (formData.providerType === "openai" || formData.providerType === "openai_chat") && (
                  <div className="flex items-start gap-2 rounded-md border border-border/60 px-3 py-2">
                    <Checkbox
                      id="single-leading-system"
                      checked={formData.singleLeadingSystem === true}
                      onCheckedChange={checked =>
                        setFormData(prev => ({
                          ...prev,
                          singleLeadingSystem: checked === true ? true : undefined,
                        }))
                      }
                      className="mt-0.5"
                    />
                    <div className="space-y-0.5">
                      <Label htmlFor="single-leading-system" className="text-xs font-medium">
                        {t("providers.modal.singleLeadingSystem")}
                      </Label>
                      <p className="text-[10px] text-muted-foreground">
                        {t("providers.modal.singleLeadingSystemHelp")}
                      </p>
                    </div>
                  </div>
                )}

              {/* API Key */}
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("providers.modal.apiKey")}</Label>
                {editingProvider ? (
                  <>
                    <div className="flex gap-2">
                      <Input
                        type="text"
                        className="h-8 flex-1 cursor-not-allowed bg-muted text-xs"
                        value={maskApiKeyDisplay(formData.apiKey)}
                        disabled
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 w-8 shrink-0 p-0"
                        title={t("providers.modal.editField")}
                        onClick={() => openFieldEdit("apiKey")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      {t("providers.modal.apiKeyHelpEdit")}
                    </p>
                  </>
                ) : (
                  <>
                    <Input
                      type="password"
                      className="h-8 text-xs"
                      placeholder={t("providers.placeholder.apiKey")}
                      value={formData.apiKey || ""}
                      onChange={e => updateForm("apiKey", e.target.value)}
                    />
                    <p className="text-[10px] text-muted-foreground">
                      {t("providers.modal.apiKeyHelpAdd")}
                    </p>
                  </>
                )}
              </div>

              {/* Custom models list */}
              <div className="space-y-2 rounded-md border border-border/60 p-3">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="use-custom-models-list"
                    disabled={vertex && formData.useCustomModelsList}
                    checked={formData.useCustomModelsList === true}
                    onCheckedChange={checked => updateForm("useCustomModelsList", checked === true)}
                  />
                  <Label
                    htmlFor="use-custom-models-list"
                    className="cursor-pointer text-xs font-medium"
                  >
                    {t("providers.modal.useCustomModelsList")}
                  </Label>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {t("providers.modal.customModelsListHelp")}
                </p>
                {formData.useCustomModelsList ? (
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <label className="text-xs font-medium min-w-0 flex-1 leading-snug">
                        {t("providers.modal.modelIds")}
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-5 shrink-0 px-1.5 text-[10px] mt-0.5"
                        disabled={!coworkHelperReady}
                        title={
                          coworkHelperReady
                            ? undefined
                            : t("providers.modal.coworkHelperRequiresId")
                        }
                        onClick={() => {
                          setCoworkHelperKey(k => k + 1);
                          setCoworkHelperOpen(true);
                        }}
                      >
                        {t("providers.modal.coworkHelper")}
                      </Button>
                    </div>
                    <textarea
                      className="w-full px-2 py-1 text-xs border rounded-md bg-background font-mono"
                      placeholder={t("providers.placeholder.customModelsList")}
                      rows={5}
                      value={customModelsText}
                      onChange={e => setCustomModelsText(e.target.value)}
                    />
                  </div>
                ) : null}
              </div>

              {/* Model Map */}
              <div className="space-y-2 rounded-md border border-border/60 p-3">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="enable-model-mapping"
                    checked={formData.modelMappingEnabled !== false}
                    onCheckedChange={checked => updateForm("modelMappingEnabled", checked === true)}
                  />
                  <Label
                    htmlFor="enable-model-mapping"
                    className="cursor-pointer text-xs font-medium"
                  >
                    {t("providers.modal.enableModelMapping")}
                  </Label>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {t("providers.modal.modelMappingHelp")}
                </p>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-muted-foreground">
                      {t("providers.modal.modelMap")}
                    </label>
                    {formData.useCustomModelsList ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-5 shrink-0 px-1.5 text-[10px]"
                        disabled={!coworkHelperReady || customModelsText.trim().length === 0}
                        title={
                          coworkHelperReady
                            ? t("providers.modal.rebuildModelMapHelp")
                            : t("providers.modal.coworkHelperRequiresId")
                        }
                        onClick={handleRebuildModelMap}
                      >
                        {t("providers.modal.rebuildModelMap")}
                      </Button>
                    ) : null}
                  </div>
                  <textarea
                    className={`w-full px-2 py-1 text-xs border rounded-md bg-background font-mono ${modelMapError ? "border-destructive" : ""} ${formData.modelMappingEnabled === false ? "opacity-60 bg-muted/20" : ""}`}
                    placeholder={`- pattern: "claude-*"\n  model: "custom-model"`}
                    rows={6}
                    readOnly={formData.modelMappingEnabled === false}
                    value={modelMapText}
                    onChange={e => {
                      const text = e.target.value;
                      setModelMapText(text);
                      validateYamlField(
                        text,
                        setModelMapError,
                        (v: ModelMapEntry[] | null) =>
                          setFormData(prev => ({ ...prev, modelMap: v ?? undefined })),
                        modelMapTimerRef
                      );
                    }}
                  />
                </div>
                {modelMapError && formData.modelMappingEnabled !== false && (
                  <p className="text-[10px] text-destructive">{modelMapError}</p>
                )}
                <p className="text-[10px] text-muted-foreground">
                  {t("providers.modal.modelMapHelp")}
                </p>
              </div>
            </CardContent>

            {/* Modal Footer: Test on left, Cancel/Submit right-aligned */}
            <div className="border-t px-4 pt-4 pb-5 flex-shrink-0 flex flex-col gap-3 sm:flex-row sm:items-center">
              <WizardEndpointTest
                wizardOpen={showAddModal}
                variants={testVariants}
                apiKey={endpointTestApiKey}
                providerId={endpointTestProviderId}
                useCustomModels={formData.useCustomModelsList === true}
                customFirstModelId={customFirstModelId}
                probeModels={formData.useCustomModelsList === true ? null : upstreamModels.models}
                disabled={saveProviderMutation.isPending}
                onPickRules={vertex ? undefined : () => setRuleTestOpen(true)}
                onTestStarted={() => setProtocolDetectNonce(n => n + 1)}
              />
              <div className="ml-auto flex w-full shrink-0 flex-wrap justify-end gap-2 sm:w-auto">
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={closeModal}>
                  {t("common.cancel")}
                </Button>
                <Button
                  size="sm"
                  className="h-7 text-xs"
                  onClick={handleAddSubmit}
                  disabled={
                    saveProviderMutation.isPending ||
                    (vertex && !customFirstModelId) ||
                    !formData.id ||
                    !formData.name ||
                    !formData.baseUrl ||
                    (formData.modelMappingEnabled !== false && !!modelMapError)
                  }
                >
                  {saveProviderMutation.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : editingProvider ? (
                    t("common.save")
                  ) : (
                    t("providers.modal.submitAdd")
                  )}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      <RuleTestDialog
        open={ruleTestOpen}
        onOpenChange={setRuleTestOpen}
        variant={testVariants?.[0] ?? null}
        apiKey={endpointTestApiKey}
        providerId={endpointTestProviderId}
        modelIds={
          formData.useCustomModelsList === true
            ? customModelsText
                .split("\n")
                .map(line => line.trim().split(";")[0]?.trim() ?? "")
                .filter(Boolean)
            : (upstreamModels.models ?? [])
        }
        fingerprint={[
          formData.baseUrl,
          formData.providerType,
          endpointTestApiKey,
          customModelsText,
          JSON.stringify(formData.headers ?? {}),
        ].join("|")}
        onAdopt={rule =>
          setFormData(prev => ({
            ...prev,
            platformRule: rule,
            openaiCompat: undefined,
          }))
        }
      />

      {/* Field edit popup (ID / API Key) */}
      {fieldEdit && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <Card className="w-full max-w-[400px] flex flex-col">
            <CardHeader className="border-b p-3 flex-shrink-0">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm">
                  {fieldEdit === "id"
                    ? t("providers.modal.editIdTitle")
                    : t("providers.modal.editApiKeyTitle")}
                </CardTitle>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0"
                  onClick={() => {
                    setFieldEdit(null);
                    setFieldEditValue("");
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-4 space-y-2">
              <Input
                type={fieldEdit === "apiKey" ? "password" : "text"}
                className={`h-8 text-xs ${fieldEdit === "id" ? "font-mono" : ""}`}
                value={fieldEditValue}
                onChange={e => {
                  const v =
                    fieldEdit === "id"
                      ? e.target.value.replace(/[^A-Za-z0-9_-]/g, "")
                      : e.target.value;
                  setFieldEditValue(v);
                }}
                autoFocus
              />
              {fieldEdit === "id" &&
              fieldEditValue &&
              existingProviderIds.has(fieldEditValue) &&
              fieldEditValue !== editingProvider?.id ? (
                <p className="text-[10px] text-destructive">{t("providers.modal.idTaken")}</p>
              ) : null}
            </CardContent>
            <div className="border-t p-3 flex-shrink-0 flex justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => {
                  setFieldEdit(null);
                  setFieldEditValue("");
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button
                size="sm"
                className="h-7 text-xs"
                onClick={confirmFieldEdit}
                disabled={fieldEditIdInvalid}
              >
                {t("common.save")}
              </Button>
            </div>
          </Card>
        </div>
      )}

      <AlertDialog
        open={saveConfirmOpen}
        onOpenChange={o => {
          setSaveConfirmOpen(o);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("providers.modal.saveConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {idChanged && apiKeyChanged
                ? t("providers.modal.saveConfirmBoth")
                : idChanged
                  ? t("providers.modal.saveConfirmIdChanged")
                  : t("providers.modal.saveConfirmApiKeyChanged")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={e => {
                e.preventDefault();
                setSaveConfirmOpen(false);
                doSubmit();
              }}
            >
              {saveProviderMutation.isPending ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                t("common.save")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CoworkAliasHelper
        key={coworkHelperKey}
        open={coworkHelperOpen}
        initialCustomModelsText={customModelsText}
        initialModelMap={formData.modelMap}
        providerId={formData.id}
        providerType={formData.providerType as AliasHashProtocol}
        aliasPrefix={aliasPrefix}
        onOpenChange={setCoworkHelperOpen}
        onApply={handleCoworkHelperApply}
      />

      <AlertDialog
        open={deleteConfirmOpen}
        onOpenChange={o => {
          setDeleteConfirmOpen(o);
          if (!o) {
            setPendingDeleteIds([]);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingDeleteIds.length > 1
                ? t("providers.deleteDialog.titleBulk", { count: pendingDeleteIds.length })
                : t("providers.deleteDialog.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteIds.length > 1
                ? t("providers.deleteDialog.descriptionBulk", { count: pendingDeleteIds.length })
                : t("providers.deleteDialog.description", {
                    name: pendingDeleteSingle?.name || t("providers.deleteDialog.thisProvider"),
                  })}
              {pendingDeleteSingle?.id ? (
                <>
                  {" "}
                  (<span className="font-mono">{pendingDeleteSingle.id}</span>)
                </>
              ) : null}{" "}
              {t("providers.deleteDialog.cannotUndo")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={e => {
                e.preventDefault();
                confirmDelete();
              }}
            >
              {deleteMutation.isPending ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                t("common.delete")
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Duplicate provider — name + new id (server copies full config including API key) */}
      {showDuplicateModal && duplicateSource && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <Card className="w-full max-w-[400px] flex flex-col">
            <CardHeader className="border-b p-3 flex-shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Copy className="h-4 w-4 text-muted-foreground" />
                  <CardTitle className="text-sm">{t("providers.duplicateModal.title")}</CardTitle>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0"
                  onClick={closeDuplicateModal}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <p className="text-[10px] text-muted-foreground font-normal pt-1">
                {t("providers.duplicateModal.description", { sourceId: duplicateSource.id })}
              </p>
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">
                  {t("providers.duplicateModal.name")} <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="text"
                  className="h-8 text-xs"
                  value={dupName}
                  onChange={e => setDupName(e.target.value)}
                  placeholder={t("providers.duplicateModal.namePlaceholder")}
                  autoFocus
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("providers.duplicateModal.newId")}</Label>
                <Input
                  type="text"
                  className="h-8 font-mono text-xs"
                  value={dupNewId}
                  onChange={e => setDupNewId(e.target.value)}
                  placeholder={t("providers.duplicateModal.idPlaceholder")}
                />
                <p className="text-[10px] text-muted-foreground">
                  {t("providers.duplicateModal.idHelp")}
                </p>
              </div>
            </CardContent>
            <div className="border-t p-3 flex-shrink-0 flex justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={closeDuplicateModal}
              >
                {t("common.cancel")}
              </Button>
              <Button
                size="sm"
                className="h-7 text-xs"
                onClick={handleDuplicateSubmit}
                disabled={
                  duplicateMutation.isPending ||
                  !dupName.trim() ||
                  !dupNewId.trim() ||
                  !duplicateSource
                }
              >
                {duplicateMutation.isPending ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  t("providers.duplicateModal.action")
                )}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
