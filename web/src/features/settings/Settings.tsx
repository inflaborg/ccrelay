import { ExperimentSettings } from "../muse/Resources";
import { useLogLimits } from "./useLogLimits";
import { LogStorage } from "./LogStorage";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ListFilter, Loader2, Plus, Trash2, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SelectField } from "@/components/select-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { api } from "@/api/client";
import { DEFAULT_LOG_MAX_BODY_BYTES } from "@ccrelay/shared/logRequest";
import { bodyLimitBytes, bodyLimitMiB } from "./bodyLimit";
import { canShowMuse, isElectronDesktop } from "@/lib/desktopShell";
import { APP_LOCALES, applyAppLocale, parseAppLocale } from "@/i18n";
import type {
  LoggingSettings,
  ConcurrencySettings,
  PatchConfigResponse,
  ServerSettings,
  RoutingSettings,
  RoutingBlockRule,
} from "@/types/api";

// ─── reusable small inputs ──────────────────────────────────────────────────

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2 h-8">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={v => onChange(v === true)}
      />
      <Label htmlFor={id} className="cursor-pointer text-xs font-normal">
        {label}
      </Label>
    </div>
  );
}

function NumberInput({
  value,
  onChange,
  min,
  max,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  className?: string;
}) {
  return (
    <Input
      type="number"
      className={`h-8 text-xs font-mono ${className ?? ""}`}
      value={value}
      min={min}
      max={max}
      onChange={e => onChange(Number(e.target.value))}
    />
  );
}

function TextInput({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <Input
      type="text"
      className={`h-8 text-xs font-mono ${className ?? ""}`}
      value={value}
      placeholder={placeholder}
      onChange={e => onChange(e.target.value)}
    />
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs font-medium">{label}</Label>
      {children}
    </div>
  );
}

function serializeRoutingForCompare(routing: RoutingSettings): string {
  return JSON.stringify({
    forward: routing.forward ?? [],
    block: routing.block ?? [],
  });
}

function cloneRouting(routing: RoutingSettings): RoutingSettings {
  return structuredClone({
    forward: routing.forward ?? [],
    block: routing.block ?? [],
  });
}

const SAVED_MESSAGE_DURATION_MS = 5000;

function SaveBar({
  disabled,
  mutation,
  onSave,
}: {
  mutation: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    isSuccess: boolean;
    data?: PatchConfigResponse;
    reset: () => void;
  };
  onSave: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const restartRequired = Boolean(mutation.isSuccess && mutation.data?.restartRequired);
  const { isSuccess, reset } = mutation;

  useEffect(() => {
    if (!isSuccess || restartRequired) {
      return;
    }
    const timer = setTimeout(() => reset(), SAVED_MESSAGE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [isSuccess, reset, restartRequired]);

  return (
    <div className="space-y-2 pt-2">
      <div className="flex items-center justify-end gap-2">
        <div className="flex-1 min-w-0 min-h-[1.25rem] flex items-center justify-end text-right">
          {mutation.isSuccess && !restartRequired && (
            <span className="text-[10px] text-green-600 dark:text-green-500">
              {t("settings.saved")}
            </span>
          )}
        </div>
        <Button
          size="sm"
          className="h-7 shrink-0 text-xs"
          disabled={disabled || mutation.isPending}
          onClick={onSave}
        >
          {mutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : t("common.save")}
        </Button>
      </div>
      {mutation.isSuccess && restartRequired && (
        <p className="text-[10px] text-amber-600 dark:text-amber-500">
          {t("settings.restartRequired")}
        </p>
      )}
      {mutation.isError && (
        <p className="text-[10px] text-destructive">{(mutation.error as Error).message}</p>
      )}
    </div>
  );
}

function RoutingSaveBar({
  mutation,
  onSave,
  hasUnsavedChanges,
  rightSlot,
}: {
  mutation: { isPending: boolean; isError: boolean; error: unknown };
  onSave: () => void;
  hasUnsavedChanges: boolean;
  rightSlot?: ReactNode;
}) {
  const { t } = useTranslation();
  const canSave = hasUnsavedChanges && !mutation.isPending;
  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
          <div className="flex min-h-[1.25rem] min-w-0 flex-1 items-center justify-end text-right">
            {hasUnsavedChanges ? (
              <span className="text-[10px] text-amber-600 dark:text-amber-500">
                {t("settings.routing.unsavedChanges")}
              </span>
            ) : (
              <span className="text-[10px] text-muted-foreground">
                {t("settings.routing.matchesConfig")}
              </span>
            )}
          </div>
          <Button
            size="sm"
            className="h-7 shrink-0 text-xs min-w-[7rem]"
            disabled={!canSave}
            onClick={onSave}
          >
            {mutation.isPending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : hasUnsavedChanges ? (
              t("settings.routing.saveRouting")
            ) : (
              t("common.upToDate")
            )}
          </Button>
        </div>
        {rightSlot != null ? <div className="flex shrink-0 items-center">{rightSlot}</div> : null}
      </div>
      {mutation.isError && (
        <p className="text-[10px] text-destructive">{(mutation.error as Error).message}</p>
      )}
    </div>
  );
}

// ─── section wrapper (always expanded) ─────────────────────────────────────

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="p-0">
      <CardHeader className="p-3 pb-2">
        <CardTitle className="text-xs font-medium">{title}</CardTitle>
        {description ? (
          <p className="text-[10px] text-muted-foreground font-normal leading-snug">
            {description}
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="p-3 pt-0 space-y-3">{children}</CardContent>
    </Card>
  );
}

// ─── Language (auto-save) ───────────────────────────────────────────────────

function LanguageSettingsSection({ locale }: { locale?: string }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  // Prefer the live UI language so the select stays correct while config catch-up / remounts race.
  const liveLocale =
    parseAppLocale(i18n.resolvedLanguage ?? i18n.language) ??
    parseAppLocale(window.CCRELAY_LOCALE) ??
    parseAppLocale(locale) ??
    "";
  const [value, setValue] = useState(liveLocale);

  useEffect(() => {
    setValue(liveLocale);
  }, [liveLocale]);

  const localeMutation = useMutation({
    mutationFn: (nextLocale: string | undefined) =>
      api.patchConfig({ section: "server", data: { locale: nextLocale } }),
    onSuccess: async (_res, nextLocale) => {
      await applyAppLocale(nextLocale);
      await queryClient.invalidateQueries({ queryKey: ["config"] });
    },
  });

  const { isSuccess: localeSaved, reset: resetLocaleMutation } = localeMutation;

  useEffect(() => {
    if (!localeSaved) {
      return;
    }
    const timer = setTimeout(() => resetLocaleMutation(), SAVED_MESSAGE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [localeSaved, resetLocaleMutation]);

  const handleLocaleChange = (next: string) => {
    const nextLocale = parseAppLocale(next);
    setValue(nextLocale ?? "");
    if (nextLocale) {
      void applyAppLocale(nextLocale);
    }
    localeMutation.mutate(nextLocale);
  };

  return (
    <Section
      title={t("settings.server.language")}
      description={t("settings.server.languageAutoSave")}
    >
      <div className="flex items-center gap-2">
        <SelectField
          value={value}
          options={APP_LOCALES.map(locale => ({
            value: locale,
            label: t(`language.${locale}`),
          }))}
          onChange={handleLocaleChange}
          className="h-8 flex-1 text-xs"
          disabled={localeMutation.isPending}
        />
        {localeMutation.isPending ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
        ) : localeMutation.isSuccess ? (
          <span className="shrink-0 text-[10px] text-green-600 dark:text-green-500">
            {t("settings.saved")}
          </span>
        ) : null}
      </div>
      {localeMutation.isError ? (
        <p className="text-[10px] text-destructive">{(localeMutation.error as Error).message}</p>
      ) : null}
    </Section>
  );
}

// ─── Server section ─────────────────────────────────────────────────────────

const SERVER_HOST_LOCAL = "127.0.0.1";
const SERVER_HOST_PUBLIC = "0.0.0.0";
const SERVER_HOST_CUSTOM = "__custom__";

function isPresetServerHost(host: string): boolean {
  return host === SERVER_HOST_LOCAL || host === SERVER_HOST_PUBLIC;
}

function serverHostOptions(t: (key: string) => string): { value: string; label: string }[] {
  return [
    { value: SERVER_HOST_LOCAL, label: t("settings.server.hostLocal") },
    { value: SERVER_HOST_PUBLIC, label: t("settings.server.hostPublic") },
    { value: SERVER_HOST_CUSTOM, label: t("settings.server.hostCustom") },
  ];
}

function ServerSection({ data }: { data: ServerSettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const electronDesktop = isElectronDesktop();
  const [form, setForm] = useState({
    port: data.port,
    host: data.host,
    autoStart: data.autoStart,
  });
  const [customHost, setCustomHost] = useState(
    () => !isPresetServerHost(data.host ?? SERVER_HOST_LOCAL)
  );
  const hostValue = form.host ?? SERVER_HOST_LOCAL;
  const hostSelectValue =
    customHost || !isPresetServerHost(hostValue) ? SERVER_HOST_CUSTOM : hostValue;

  const serverMutation = useMutation({
    mutationFn: (d: Record<string, unknown>) => api.patchConfig({ section: "server", data: d }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["config"] }),
  });

  const saveServerSettings = () => {
    serverMutation.mutate({
      port: form.port,
      host: form.host,
      ...(electronDesktop ? {} : { autoStart: form.autoStart }),
    });
  };

  return (
    <Section title={t("settings.server.title")}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("settings.server.port")}>
          <NumberInput
            value={form.port ?? 7575}
            onChange={v => setForm(f => ({ ...f, port: v }))}
            min={1}
            max={65535}
          />
        </Field>
        <Field label={t("settings.server.host")}>
          <div className="space-y-1.5">
            <SelectField
              value={hostSelectValue}
              options={serverHostOptions(t)}
              onChange={v => {
                if (v === SERVER_HOST_CUSTOM) {
                  setCustomHost(true);
                  return;
                }
                setCustomHost(false);
                setForm(f => ({ ...f, host: v }));
              }}
              className="h-8 text-xs"
            />
            {hostSelectValue === SERVER_HOST_CUSTOM && (
              <TextInput
                value={hostValue}
                onChange={v => setForm(f => ({ ...f, host: v }))}
                placeholder="127.0.0.1"
              />
            )}
          </div>
        </Field>
      </div>
      {!electronDesktop && (
        <Toggle
          checked={form.autoStart ?? true}
          onChange={v => setForm(f => ({ ...f, autoStart: v }))}
          label={t("settings.server.autoStart")}
        />
      )}
      <SaveBar mutation={serverMutation} onSave={saveServerSettings} />
    </Section>
  );
}

// ─── forward rule editor ────────────────────────────────────────────────────

/** Normalized path key for bucketing forward rules in the settings UI (file order unchanged). */
function normalizeForwardPathForBucket(path: string): string {
  let p = path.trim();
  if (!p) return "";
  if (!p.startsWith("/")) p = `/${p}`;
  if (p.length > 1 && p.endsWith("/")) {
    p = p.slice(0, -1);
  }
  return p;
}

type ForwardGroupId =
  | "anthropic_messages"
  | "openai_chat"
  | "openai_responses"
  | "openai_models"
  | "anthropic_models"
  | "custom";

const FORWARD_GROUP_ORDER: ForwardGroupId[] = [
  "anthropic_messages",
  "openai_chat",
  "openai_responses",
  "openai_models",
  "anthropic_models",
  "custom",
];

const FORWARD_GROUP_I18N_KEYS: Record<ForwardGroupId, { title: string; hint: string }> = {
  anthropic_messages: {
    title: "settings.routing.group.anthropicMessages",
    hint: "settings.routing.group.anthropicMessagesHint",
  },
  openai_chat: {
    title: "settings.routing.group.openaiChat",
    hint: "settings.routing.group.openaiChatHint",
  },
  openai_responses: {
    title: "settings.routing.group.openaiResponses",
    hint: "settings.routing.group.openaiResponsesHint",
  },
  openai_models: {
    title: "settings.routing.group.openaiModels",
    hint: "settings.routing.group.openaiModelsHint",
  },
  anthropic_models: {
    title: "settings.routing.group.anthropicModels",
    hint: "settings.routing.group.anthropicModelsHint",
  },
  custom: {
    title: "settings.routing.group.custom",
    hint: "settings.routing.group.customHint",
  },
};

function forwardRuleGroupId(path: string): ForwardGroupId {
  const p = normalizeForwardPathForBucket(path);
  if (!p) {
    return "custom";
  }
  if (
    p === "/v1/messages" ||
    p === "/anthropic/v1/messages" ||
    p === "/v1/messages/count_tokens" ||
    p === "/anthropic/v1/messages/count_tokens"
  ) {
    return "anthropic_messages";
  }
  if (p === "/v1/chat/completions" || p === "/openai/chat/completions") {
    return "openai_chat";
  }
  if (p === "/v1/responses" || p === "/openai/responses") {
    return "openai_responses";
  }
  if (p === "/v1/models" || p === "/openai/models") {
    return "openai_models";
  }
  if (p === "/anthropic/v1/models") {
    return "anthropic_models";
  }
  return "custom";
}

function buildForwardDisplayGroups(items: Array<{ path: string; provider: string }>): Array<{
  id: ForwardGroupId;
  rows: Array<{ flatIndex: number; rule: { path: string; provider: string } }>;
}> {
  const buckets: Record<
    ForwardGroupId,
    Array<{ flatIndex: number; rule: { path: string; provider: string } }>
  > = {
    anthropic_messages: [],
    openai_chat: [],
    openai_responses: [],
    openai_models: [],
    anthropic_models: [],
    custom: [],
  };
  items.forEach((rule, flatIndex) => {
    buckets[forwardRuleGroupId(rule.path)].push({ flatIndex, rule });
  });
  const groups = FORWARD_GROUP_ORDER.map(id => ({
    id,
    rows: buckets[id],
  })).filter(g => g.rows.length > 0);
  groups.sort((a, b) => {
    const aMin = Math.min(...a.rows.map(r => r.flatIndex));
    const bMin = Math.min(...b.rows.map(r => r.flatIndex));
    if (aMin !== bMin) return aMin - bMin;
    return FORWARD_GROUP_ORDER.indexOf(a.id) - FORWARD_GROUP_ORDER.indexOf(b.id);
  });
  return groups;
}

function ForwardRuleEditor({
  items,
  onChange,
  providerOptions,
}: {
  items: Array<{ path: string; provider: string }>;
  onChange: (v: Array<{ path: string; provider: string }>) => void;
  providerOptions: Array<{ value: string; label: string }>;
}) {
  const { t } = useTranslation();
  const groups = useMemo(
    () =>
      buildForwardDisplayGroups(items).map(g => ({
        ...g,
        title: t(FORWARD_GROUP_I18N_KEYS[g.id].title),
        hint: t(FORWARD_GROUP_I18N_KEYS[g.id].hint),
      })),
    [items, t]
  );

  return (
    <div className="space-y-3">
      {items.length > 0 ? (
        <div className="grid grid-cols-[1fr_1fr_28px] gap-1.5 text-[10px] text-muted-foreground px-0.5">
          <span>{t("settings.routing.column.path")}</span>
          <span>{t("settings.routing.column.provider")}</span>
          <span />
        </div>
      ) : null}

      {groups.map(group => (
        <div
          key={group.id}
          className="rounded-md border border-border/60 bg-muted/15 p-2 space-y-1.5"
        >
          <div className="px-0.5 space-y-0.5 border-b border-border/45 pb-1.5">
            <p className="text-[11px] font-semibold text-foreground/90 leading-tight">
              {group.title}
            </p>
            <p className="text-[10px] text-muted-foreground leading-snug">{group.hint}</p>
          </div>
          <div className="space-y-1.5 pt-0.5">
            {group.rows.map(({ flatIndex, rule }) => (
              <div key={`fwd-${flatIndex}`} className="grid grid-cols-[1fr_1fr_28px] gap-1.5">
                <Input
                  type="text"
                  className="h-7 text-xs font-mono min-w-0"
                  value={rule.path}
                  placeholder={t("settings.routing.placeholder.forwardPath")}
                  onChange={e => {
                    const n = [...items];
                    n[flatIndex] = { ...n[flatIndex], path: e.target.value };
                    onChange(n);
                  }}
                />
                <SelectField
                  value={rule.provider}
                  options={providerOptions}
                  onChange={v => {
                    const n = [...items];
                    n[flatIndex] = { ...n[flatIndex], provider: v };
                    onChange(n);
                  }}
                  className="h-7 text-xs"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() => onChange(items.filter((_, j) => j !== flatIndex))}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      ))}

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 text-xs gap-1"
        onClick={() => onChange([...items, { path: "", provider: "auto" }])}
      >
        <Plus className="h-3 w-3" /> {t("settings.routing.addRule")}
      </Button>
      <p className="text-[10px] text-muted-foreground">{t("settings.routing.evaluationHelp")}</p>
    </div>
  );
}

function dedupePreserveProviderIds(ids: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    const t = id.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function mergeBlockProviderCondition(
  providers: string[],
  providerNot: string[]
): RoutingBlockRule["condition"] | undefined {
  if (providers.length === 0 && providerNot.length === 0) return undefined;
  const c: NonNullable<RoutingBlockRule["condition"]> = {};
  if (providers.length > 0) c.providers = providers;
  if (providerNot.length > 0) c.providerNot = providerNot;
  return c;
}

function summarizeBlockConditionForRow(
  cond: RoutingBlockRule["condition"] | undefined,
  providerIdOptions: Array<{ value: string; label: string }>,
  t: (key: string) => string
): { summary: string; title: string } {
  const allow = dedupePreserveProviderIds(cond?.providers ?? []);
  const skip = dedupePreserveProviderIds(cond?.providerNot ?? []);
  const labelOf = (id: string) => providerIdOptions.find(o => o.value === id)?.label ?? id;
  if (allow.length === 0 && skip.length === 0) {
    return {
      summary: t("settings.routing.blockCondition.anyProvider"),
      title: t("settings.routing.blockCondition.noConditionHint"),
    };
  }
  const parts: string[] = [];
  if (allow.length > 0) {
    parts.push(`${t("settings.routing.blockCondition.only")} ${allow.map(labelOf).join(", ")}`);
  }
  if (skip.length > 0) {
    parts.push(`${t("settings.routing.blockCondition.unless")} ${skip.map(labelOf).join(", ")}`);
  }
  const summary = parts.join(" · ");
  return { summary, title: summary };
}

function BlockConditionProviderLists({
  allowIds,
  skipIds,
  onChangeAllow,
  onChangeSkip,
  providerIdOptions,
}: {
  allowIds: string[];
  skipIds: string[];
  onChangeAllow: (next: string[]) => void;
  onChangeSkip: (next: string[]) => void;
  providerIdOptions: Array<{ value: string; label: string }>;
}) {
  const { t } = useTranslation();
  const allowAvail = providerIdOptions.filter(o => !allowIds.includes(o.value));
  const skipAvail = providerIdOptions.filter(o => !skipIds.includes(o.value));
  const unlessBlocksAllow = skipIds.length > 0;
  const allowBlocksUnless = allowIds.length > 0;

  return (
    <div className="flex flex-col gap-4 pl-0.5">
      <fieldset
        disabled={unlessBlocksAllow}
        className={cn(
          "min-w-0 space-y-1 rounded-md border border-border/50 p-2",
          unlessBlocksAllow && "opacity-[0.45] saturate-75"
        )}
      >
        <legend className="sr-only">{t("settings.routing.blockCondition.onlyWhenLabel")}</legend>
        <p className="text-[10px] text-muted-foreground leading-tight">
          {t("settings.routing.blockCondition.onlyWhen")}
          <span className="font-mono text-[9px] text-foreground/70">
            {" "}
            {t("settings.routing.blockCondition.onlyWhenYaml")}
          </span>
        </p>
        {unlessBlocksAllow ? (
          <p className="text-[9px] text-muted-foreground leading-snug italic">
            {t("settings.routing.blockCondition.clearUnless")}
          </p>
        ) : null}
        <div className="flex flex-wrap items-start gap-1 pt-0.5">
          {allowIds.map(id => {
            const label = providerIdOptions.find(o => o.value === id)?.label ?? id;
            return (
              <Badge
                key={id}
                variant="secondary"
                className="h-6 gap-0.5 pr-1 pl-2 font-mono font-normal text-[10px]"
              >
                {label}
                <button
                  type="button"
                  className="rounded-sm p-0.5 hover:bg-muted-foreground/15"
                  onClick={() => onChangeAllow(allowIds.filter(x => x !== id))}
                  aria-label={t("settings.routing.blockCondition.removeProvider", { id })}
                >
                  <X className="h-3 w-3 shrink-0" />
                </button>
              </Badge>
            );
          })}
          <div className="w-full min-w-[120px] max-w-[260px]">
            <SelectField
              options={allowAvail}
              placeholder={
                providerIdOptions.length === 0
                  ? t("settings.routing.blockCondition.noProvidersLoaded")
                  : allowAvail.length === 0 && allowIds.length > 0
                    ? t("settings.routing.blockCondition.allSelected")
                    : t("settings.routing.blockCondition.addProviderId")
              }
              onChange={v => {
                if (!v || allowIds.includes(v)) return;
                onChangeAllow([...allowIds, v]);
              }}
              disabled={
                unlessBlocksAllow || providerIdOptions.length === 0 || allowAvail.length === 0
              }
              className="h-7 text-[10px] px-2"
            />
          </div>
        </div>
      </fieldset>

      <fieldset
        disabled={allowBlocksUnless}
        className={cn(
          "min-w-0 space-y-1 rounded-md border border-border/50 p-2",
          allowBlocksUnless && "opacity-[0.45] saturate-75"
        )}
      >
        <legend className="sr-only">{t("settings.routing.blockCondition.unlessLabel")}</legend>
        <p className="text-[10px] text-muted-foreground leading-tight">
          {t("settings.routing.blockCondition.unlessWhen")}
          <span className="font-mono text-[9px] text-foreground/70">
            {" "}
            {t("settings.routing.blockCondition.unlessYaml")}
          </span>
        </p>
        {allowBlocksUnless ? (
          <p className="text-[9px] text-muted-foreground leading-snug italic">
            {t("settings.routing.blockCondition.clearOnlyWhen")}
          </p>
        ) : null}
        <div className="flex flex-wrap items-start gap-1 pt-0.5">
          {skipIds.map(id => {
            const label = providerIdOptions.find(o => o.value === id)?.label ?? id;
            return (
              <Badge
                key={id}
                variant="outline"
                className="h-6 gap-0.5 pr-1 pl-2 font-mono font-normal text-[10px]"
              >
                {label}
                <button
                  type="button"
                  className="rounded-sm p-0.5 hover:bg-muted"
                  onClick={() => onChangeSkip(skipIds.filter(x => x !== id))}
                  aria-label={t("settings.routing.blockCondition.removeProvider", { id })}
                >
                  <X className="h-3 w-3 shrink-0" />
                </button>
              </Badge>
            );
          })}
          <div className="w-full min-w-[120px] max-w-[260px]">
            <SelectField
              options={skipAvail}
              placeholder={
                providerIdOptions.length === 0
                  ? t("settings.routing.blockCondition.noProvidersLoaded")
                  : skipAvail.length === 0 && skipIds.length > 0
                    ? t("settings.routing.blockCondition.allSelected")
                    : t("settings.routing.blockCondition.addProviderId")
              }
              onChange={v => {
                if (!v || skipIds.includes(v)) return;
                onChangeSkip([...skipIds, v]);
              }}
              disabled={
                allowBlocksUnless || providerIdOptions.length === 0 || skipAvail.length === 0
              }
              className="h-7 text-[10px] px-2"
            />
          </div>
        </div>
      </fieldset>
    </div>
  );
}

function BlockRuleEditor({
  items,
  onChange,
  providerIdOptions,
}: {
  items: RoutingBlockRule[];
  onChange: (v: RoutingBlockRule[]) => void;
  providerIdOptions: Array<{ value: string; label: string }>;
}) {
  const { t } = useTranslation();
  const [conditionModalIndex, setConditionModalIndex] = useState<number | null>(null);
  const [draftAllow, setDraftAllow] = useState<string[]>([]);
  const [draftSkip, setDraftSkip] = useState<string[]>([]);

  const openConditionModal = (rowIndex: number) => {
    const row = items[rowIndex];
    let nextAllow = dedupePreserveProviderIds(row?.condition?.providers ?? []);
    const nextSkip = dedupePreserveProviderIds(row?.condition?.providerNot ?? []);
    // Editor is mutually exclusive; YAML may set both — keep Unless (matches default routing style).
    if (nextAllow.length > 0 && nextSkip.length > 0) {
      nextAllow = [];
    }
    setDraftAllow(nextAllow);
    setDraftSkip(nextSkip);
    setConditionModalIndex(rowIndex);
  };

  const patchDraftAllow = (next: string[]) => {
    setDraftAllow(next);
    if (next.length > 0) {
      setDraftSkip([]);
    }
  };

  const patchDraftSkip = (next: string[]) => {
    setDraftSkip(next);
    if (next.length > 0) {
      setDraftAllow([]);
    }
  };

  const applyConditionModal = () => {
    if (conditionModalIndex === null) return;
    const n = [...items];
    const a = dedupePreserveProviderIds(draftAllow);
    const s = dedupePreserveProviderIds(draftSkip);
    const condition =
      a.length > 0 ? mergeBlockProviderCondition(a, []) : mergeBlockProviderCondition([], s);
    n[conditionModalIndex] = {
      ...n[conditionModalIndex],
      condition,
    };
    onChange(n);
    setConditionModalIndex(null);
  };

  return (
    <div className="space-y-1.5">
      {items.length > 0 && (
        <div className="grid grid-cols-[1fr_1fr_72px_minmax(9rem,11rem)_28px] gap-1.5 text-[10px] text-muted-foreground px-0.5 items-end">
          <span>{t("settings.routing.column.path")}</span>
          <span>{t("settings.routing.column.response")}</span>
          <span>{t("settings.routing.column.code")}</span>
          <span>{t("settings.routing.column.condition")}</span>
          <span />
        </div>
      )}
      {items.map((item, i) => {
        const { summary, title } = summarizeBlockConditionForRow(
          item.condition,
          providerIdOptions,
          t
        );
        return (
          <div
            key={i}
            className="grid grid-cols-[1fr_1fr_72px_minmax(9rem,11rem)_28px] gap-1.5 items-center"
          >
            <Input
              type="text"
              className="h-7 text-xs font-mono min-w-0"
              value={item.path}
              placeholder={t("settings.routing.placeholder.blockPath")}
              onChange={e => {
                const n = [...items];
                n[i] = { ...n[i], path: e.target.value };
                onChange(n);
              }}
            />
            <Input
              type="text"
              className="h-7 text-xs font-mono min-w-0"
              value={item.response}
              placeholder={t("settings.routing.placeholder.blockResponse")}
              onChange={e => {
                const n = [...items];
                n[i] = { ...n[i], response: e.target.value };
                onChange(n);
              }}
            />
            <Input
              type="number"
              className="h-7 text-xs font-mono w-full min-w-[4rem]"
              value={item.code}
              onChange={e => {
                const n = [...items];
                n[i] = { ...n[i], code: Number(e.target.value) || 200 };
                onChange(n);
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 min-w-0 px-2 gap-1 justify-start text-[10px] font-normal font-mono"
              title={title}
              onClick={() => openConditionModal(i)}
            >
              <ListFilter className="h-3 w-3 shrink-0 opacity-80" aria-hidden />
              <span className="truncate text-left">{summary}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 shrink-0 text-muted-foreground hover:text-destructive"
              onClick={() => onChange(items.filter((_, j) => j !== i))}
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 text-xs gap-1"
        onClick={() =>
          onChange([...items, { path: "", response: "", code: 200, condition: undefined }])
        }
      >
        <Plus className="h-3 w-3" /> {t("settings.routing.add")}
      </Button>
      <p className="text-[10px] text-muted-foreground">{t("settings.routing.blockHelp")}</p>

      <Dialog
        open={conditionModalIndex !== null}
        onOpenChange={open => {
          if (!open) setConditionModalIndex(null);
        }}
      >
        <DialogContent className="sm:max-w-lg" onClick={e => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{t("settings.routing.blockConditionModal.title")}</DialogTitle>
            <DialogDescription>
              {t("settings.routing.blockConditionModal.description")}
            </DialogDescription>
          </DialogHeader>
          <BlockConditionProviderLists
            allowIds={draftAllow}
            skipIds={draftSkip}
            onChangeAllow={patchDraftAllow}
            onChangeSkip={patchDraftSkip}
            providerIdOptions={providerIdOptions}
          />
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConditionModalIndex(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="button" size="sm" onClick={applyConditionModal}>
              {t("common.apply")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Routing section ────────────────────────────────────────────────────────

function RoutingSection({
  routing,
  routingDefaults,
  providerOptions,
}: {
  routing: RoutingSettings;
  routingDefaults: RoutingSettings | undefined;
  providerOptions: Array<{ value: string; label: string }>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => cloneRouting(routing));
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);

  const providerIdOptions = useMemo(
    () => providerOptions.filter(o => o.value !== "auto"),
    [providerOptions]
  );

  const savedRouting = useMemo(() => cloneRouting(routing), [routing]);
  const hasUnsavedChanges = useMemo(
    () => serializeRoutingForCompare(form) !== serializeRoutingForCompare(savedRouting),
    [form, savedRouting]
  );

  const mutation = useMutation({
    mutationFn: (d: RoutingSettings) =>
      api.patchConfig({ section: "routing", data: d as unknown as Record<string, unknown> }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["config"] }),
  });

  const defaultsAvailable = routingDefaults !== undefined;

  return (
    <Section title={t("settings.routing.title")}>
      <Field label={t("settings.routing.forwardRules")}>
        <ForwardRuleEditor
          items={form.forward ?? []}
          onChange={v => setForm(f => ({ ...f, forward: v }))}
          providerOptions={providerOptions}
        />
      </Field>
      <Field label={t("settings.routing.blockRules")}>
        <BlockRuleEditor
          items={form.block ?? []}
          onChange={v => setForm(f => ({ ...f, block: v }))}
          providerIdOptions={providerIdOptions}
        />
      </Field>
      <div className="rounded-md border border-border/70 bg-muted/25 p-2.5 text-[11px] text-muted-foreground space-y-1.5 leading-snug">
        <p className="text-foreground/90 font-medium text-xs">
          {t("settings.routing.helpBox.title")}
        </p>
        <p>{t("settings.routing.helpBox.description")}</p>
      </div>
      <RoutingSaveBar
        mutation={mutation}
        onSave={() => mutation.mutate(form)}
        hasUnsavedChanges={hasUnsavedChanges}
        rightSlot={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs whitespace-nowrap"
            disabled={!defaultsAvailable || mutation.isPending}
            title={
              defaultsAvailable
                ? t("settings.routing.restoreTooltipEnabled")
                : t("settings.routing.restoreTooltipDisabled")
            }
            onClick={() => setRestoreConfirmOpen(true)}
          >
            {t("settings.routing.restore")}
          </Button>
        }
      />
      <AlertDialog open={restoreConfirmOpen} onOpenChange={setRestoreConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("settings.routing.restoreDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings.routing.restoreDialog.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className={cn(
                "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90",
                "focus-visible:ring-ring"
              )}
              onClick={e => {
                e.preventDefault();
                if (routingDefaults) {
                  setForm(cloneRouting(routingDefaults));
                }
                setRestoreConfirmOpen(false);
              }}
            >
              {t("settings.routing.restoreDialog.action")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}

// ─── Concurrency section ────────────────────────────────────────────────────

function ConcurrencySection({ data }: { data: ConcurrencySettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(data);

  const mutation = useMutation({
    mutationFn: (d: ConcurrencySettings) =>
      api.patchConfig({ section: "concurrency", data: d as unknown as Record<string, unknown> }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["config"] }),
  });

  const retry = form.retry429 ?? { enabled: true, maxRetries: 3, delayMs: 1000 };

  return (
    <Section title={t("settings.concurrency.title")}>
      <Toggle
        checked={form.enabled}
        onChange={v => setForm(f => ({ ...f, enabled: v }))}
        label={t("settings.concurrency.enable")}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("settings.concurrency.maxWorkers")}>
          <NumberInput
            value={form.maxWorkers ?? 3}
            onChange={v => setForm(f => ({ ...f, maxWorkers: v }))}
            min={1}
          />
        </Field>
        <Field label={t("settings.concurrency.maxQueueSize")}>
          <NumberInput
            value={form.maxQueueSize ?? 100}
            onChange={v => setForm(f => ({ ...f, maxQueueSize: v }))}
            min={1}
          />
        </Field>
        <Field label={t("settings.concurrency.requestTimeout")}>
          <NumberInput
            value={form.requestTimeout ?? 0}
            onChange={v => setForm(f => ({ ...f, requestTimeout: v }))}
            min={0}
          />
        </Field>
        <Field label={t("settings.concurrency.upstreamTimeout")}>
          <NumberInput
            value={form.upstreamTimeout ?? 600}
            onChange={v => setForm(f => ({ ...f, upstreamTimeout: v }))}
            min={0}
          />
        </Field>
      </div>
      <div className="border-t border-border/50 pt-3 space-y-2">
        <p className="text-[10px] font-medium text-foreground/80">
          {t("settings.concurrency.retry429.title")}
        </p>
        <Toggle
          checked={retry.enabled}
          onChange={v => setForm(f => ({ ...f, retry429: { ...retry, enabled: v } }))}
          label={t("settings.concurrency.retry429.enable")}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("settings.concurrency.retry429.maxRetries")}>
            <NumberInput
              value={retry.maxRetries ?? 3}
              onChange={v => setForm(f => ({ ...f, retry429: { ...retry, maxRetries: v } }))}
              min={0}
            />
          </Field>
          <Field label={t("settings.concurrency.retry429.delay")}>
            <NumberInput
              value={retry.delayMs ?? 1000}
              onChange={v => setForm(f => ({ ...f, retry429: { ...retry, delayMs: v } }))}
              min={0}
            />
          </Field>
        </div>
      </div>
      {form.routes && form.routes.length > 0 && (
        <div className="border-t border-border/50 pt-3">
          <p className="text-[10px] text-muted-foreground">
            {t("settings.concurrency.routeOverrides", { count: form.routes.length })}
          </p>
        </div>
      )}
      <SaveBar mutation={mutation} onSave={() => mutation.mutate(form)} />
    </Section>
  );
}

// ─── Logging section ────────────────────────────────────────────────────────

function LoggingSection({ data }: { data: LoggingSettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(data);

  const limits = useLogLimits(data);
  const limitId = useId();
  const [unlimited, setUnlimited] = useState(data.maxBodyBytes === 0);
  const [limitMiB, setLimitMiB] = useState(() =>
    bodyLimitMiB(data.maxBodyBytes || DEFAULT_LOG_MAX_BODY_BYTES)
  );
  const maxBodyBytes = unlimited ? 0 : bodyLimitBytes(limitMiB);

  const mutation = useMutation({
    mutationFn: (d: LoggingSettings) => api.patchConfig({ section: "logging", data: { ...d } }),
    onSuccess: async () => {
      limits.saved();
      await queryClient.invalidateQueries({ queryKey: ["config"] });
    },
  });

  const db = form.database ?? { type: "sqlite" as const };
  const storeBodies = form.storeBodies ?? form.enabled ?? true;
  const invalidLimit = storeBodies && maxBodyBytes === undefined;
  const databaseChanged = JSON.stringify(form.database) !== JSON.stringify(data.database);

  return (
    <Section title={t("settings.logging.title")}>
      <Toggle
        checked={storeBodies}
        onChange={v => setForm(f => ({ ...f, storeBodies: v, enabled: undefined }))}
        label={t("settings.logging.enable")}
      />
      <p className="text-[11px] text-muted-foreground -mt-1">{t("settings.logging.enableHint")}</p>
      <div className="space-y-1.5">
        <Label htmlFor={limitId} className="text-xs font-medium">
          {t("settings.logging.bodyLimit")}
        </Label>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div className="relative w-36">
            <Input
              id={limitId}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              className="h-8 pr-12 font-mono text-xs"
              value={unlimited ? "" : limitMiB}
              disabled={!storeBodies || unlimited || mutation.isPending}
              aria-invalid={invalidLimit}
              aria-describedby={`${limitId}-hint`}
              onChange={e => {
                setLimitMiB(e.target.value);
                mutation.reset();
              }}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
              MiB
            </span>
          </div>
          <Toggle
            checked={unlimited}
            disabled={!storeBodies || mutation.isPending}
            label={t("settings.logging.unlimited")}
            onChange={value => {
              setUnlimited(value);
              mutation.reset();
            }}
          />
        </div>
        <p
          id={`${limitId}-hint`}
          className={cn("text-[11px]", invalidLimit ? "text-destructive" : "text-muted-foreground")}
        >
          {invalidLimit
            ? t("settings.logging.invalidBodyLimit")
            : unlimited
              ? t("settings.logging.unlimitedHint")
              : t("settings.logging.bodyLimitHint")}
        </p>
      </div>
      <LogStorage
        limits={limits}
        sqlite={db.type === "sqlite"}
        busy={mutation.isPending || databaseChanged}
      />
      <Field label={t("settings.logging.databaseType")}>
        <SelectField
          value={db.type}
          options={[
            { value: "sqlite", label: "SQLite" },
            { value: "postgres", label: "PostgreSQL" },
          ]}
          onChange={v =>
            setForm(f => ({ ...f, database: { ...db, type: v as "sqlite" | "postgres" } }))
          }
          className="h-8 text-xs"
        />
      </Field>
      {db.type === "sqlite" ? (
        <>
          <Field label={t("settings.logging.databasePath")}>
            <TextInput
              value={db.path ?? ""}
              onChange={v =>
                setForm(f => ({
                  ...f,
                  database: { ...db, path: v || undefined },
                }))
              }
              placeholder={t("settings.logging.databasePathPlaceholder")}
            />
          </Field>
          {"acquireVsCodeApi" in window && (
            <Field label={t("settings.logging.sqlite3Executable")}>
              <TextInput
                value={db.sqlite3Executable ?? ""}
                onChange={v =>
                  setForm(f => ({
                    ...f,
                    database: {
                      ...db,
                      sqlite3Executable: v.trim() ? v.trim() : undefined,
                    },
                  }))
                }
                placeholder={t("settings.logging.sqlite3ExecutablePlaceholder")}
              />
            </Field>
          )}
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("settings.logging.host")}>
            <TextInput
              value={db.host ?? ""}
              onChange={v => setForm(f => ({ ...f, database: { ...db, host: v } }))}
              placeholder="localhost"
            />
          </Field>
          <Field label={t("settings.logging.port")}>
            <NumberInput
              value={db.port ?? 5432}
              onChange={v => setForm(f => ({ ...f, database: { ...db, port: v } }))}
            />
          </Field>
          <Field label={t("settings.logging.databaseName")}>
            <TextInput
              value={db.name ?? ""}
              onChange={v => setForm(f => ({ ...f, database: { ...db, name: v } }))}
              placeholder="ccrelay"
            />
          </Field>
          <Field label={t("settings.logging.user")}>
            <TextInput
              value={db.user ?? ""}
              onChange={v => setForm(f => ({ ...f, database: { ...db, user: v } }))}
            />
          </Field>
          <Field label={t("settings.logging.password")}>
            <TextInput
              value={db.password ?? ""}
              onChange={v => setForm(f => ({ ...f, database: { ...db, password: v } }))}
              placeholder={t("settings.logging.passwordPlaceholder")}
            />
          </Field>
          <div className="flex items-end">
            <Toggle
              checked={db.ssl ?? false}
              onChange={v => setForm(f => ({ ...f, database: { ...db, ssl: v } }))}
              label={t("settings.logging.ssl")}
            />
          </div>
        </div>
      )}
      <SaveBar
        mutation={mutation}
        disabled={invalidLimit || !limits.valid}
        onSave={() =>
          mutation.mutate({
            storeBodies,
            ...(storeBodies && { maxBodyBytes }),
            ...(limits.dirty && { retention: limits.retention }),
            ...(databaseChanged && { database: form.database }),
          })
        }
      />
    </Section>
  );
}

// ─── main component ─────────────────────────────────────────────────────────

export default function Settings() {
  const { t } = useTranslation();
  const { data, isLoading } = useQuery({
    queryKey: ["config"],
    queryFn: () => api.getConfig(),
  });

  const { data: providersData } = useQuery({
    queryKey: ["providers"],
    queryFn: () => api.getProviders(),
  });

  const providerOptions = [
    { value: "auto", label: t("settings.providerOption.auto") },
    ...(providersData?.providers ?? []).map(p => ({
      value: p.id,
      label: p.name || p.id,
    })),
  ];

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-base font-semibold tracking-tight">{t("settings.title")}</h2>
        <p className="text-xs text-muted-foreground">{t("settings.subtitle")}</p>
      </div>

      {isLoading ? (
        <Card className="p-0">
          <CardContent className="p-3">
            <div className="h-24 animate-pulse bg-muted rounded" />
          </CardContent>
        </Card>
      ) : data ? (
        <>
          <LanguageSettingsSection locale={data.server?.locale} />
          {import.meta.env.MODE !== "vscode" &&
            canShowMuse(data.availableExperiments?.museAgent) && (
              <Section title={t("muse.experiments")}>
                <ExperimentSettings enabled={data.experiments?.museAgent === true} />
              </Section>
            )}
          <ServerSection data={data.server} />
          <RoutingSection
            key={JSON.stringify(data.routing)}
            routing={{
              forward: data.routing?.forward ?? [],
              block: data.routing?.block ?? [],
            }}
            routingDefaults={data.routingDefaults}
            providerOptions={providerOptions}
          />
          <ConcurrencySection data={data.concurrency} />
          <LoggingSection data={data.logging} />
        </>
      ) : (
        <Card className="p-0">
          <CardContent className="p-6 text-center text-xs text-muted-foreground">
            {t("settings.loadError")}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
