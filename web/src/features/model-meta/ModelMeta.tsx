import { CapabilityFields, CapabilityNotice, featureKeys, wireNames } from "./CapabilityFields";
import { modelProfilesKey, useModelProfiles, profileForSlug, findProfile } from "./profiles";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { SlidersHorizontal } from "lucide-react";
import {
  codexBudget,
  resolveModelCapabilities,
  modelConnection,
  type ModelConnection,
  modelKey,
  defaultModelCapabilities,
  type ModelProfile,
  type ModelProfilesResponse,
  type CodexOverrides,
} from "@ccrelay/model-meta";
import { api } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { SelectField } from "@/components/select-field";
import type { CodexVisionConfig } from "@/types/api";

const fmt = (n: number) => n.toLocaleString();

export function GlobalModelDialog({
  providerId,
  onClose,
}: {
  providerId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { data, error } = useModelProfiles();
  const [selection, setSelection] = useState<string>();
  const [custom, setCustom] = useState("");
  const models = data?.profiles.filter(p => p.providerId === providerId) ?? [];
  const selected = selection ?? models[0]?.modelId ?? "";
  const modelId = selected || custom.trim();
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {t("modelMeta.title")} · {providerId}
          </DialogTitle>
          <DialogDescription className="text-xs">{t("modelMeta.description")}</DialogDescription>
        </DialogHeader>
        {!data ? (
          <p>{error?.message ?? t("modelMeta.loading")}</p>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="meta-model-id">{t("modelMeta.id")}</Label>
              {models.length > 0 && (
                <SelectField
                  value={selected}
                  options={[
                    { value: "", label: t("modelMeta.other") },
                    ...models.map(m => ({ value: m.modelId, label: m.modelId })),
                  ]}
                  onChange={setSelection}
                />
              )}
              {!selected && (
                <Input
                  id="meta-model-id"
                  className="font-mono text-xs"
                  value={custom}
                  placeholder={t("modelMeta.other")}
                  onChange={e => setCustom(e.target.value)}
                />
              )}
            </div>
            {modelId && (
              <ProfileEditor
                key={modelId}
                connection={data.connections[providerId] ?? modelConnection({})}
                profile={findProfile(data, { providerId, modelId })}
                onClose={onClose}
              />
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function CodexModelSummary({ slug, vision }: { slug: string; vision?: CodexVisionConfig }) {
  const { t } = useTranslation();
  const { data, error } = useModelProfiles();
  const [open, setOpen] = useState(false);
  if (!data)
    return (
      <p className="text-xs text-muted-foreground">{error?.message ?? t("modelMeta.loading")}</p>
    );
  const profile = profileForSlug(data, slug);
  const bulkImage =
    vision && !vision.inherit ? vision.all || vision.modelIds.includes(slug) : undefined;
  const connection = data.connections[profile.providerId] ?? modelConnection({});
  const caps = resolveModelCapabilities(
    profile.modelId,
    connection,
    profile.global,
    profile.codex,
    bulkImage
  );
  const meta = { ...profile.global, ...profile.codex };
  const budget = codexBudget(meta, data.toml);
  const custom = Object.keys(profile.codex).length > 0;
  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium tabular-nums">
          {t("modelMeta.contextWindow")} {fmt(budget.contextWindow)}
        </span>
        <span className="text-muted-foreground">
          {t("modelMeta.compact")} {fmt(budget.autoCompact)}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-6 gap-1 px-2 text-xs"
          onClick={() => setOpen(true)}
        >
          <SlidersHorizontal className="size-3" />
          {t("modelMeta.edit")}
        </Button>
      </div>
      <p className="text-muted-foreground">
        {[
          data.connections[profile.providerId] &&
            (connection.nativeGemini ? "Gemini · Vertex AI" : wireNames[connection.wire]),
          t(custom || bulkImage !== undefined ? "modelMeta.custom" : "modelMeta.inherit"),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <div className="flex flex-wrap gap-1">
        {featureKeys
          .filter(key => caps[key])
          .map(key => (
            <span key={key} className="rounded bg-muted px-1.5 py-0.5 text-[11px]">
              {t(`modelMeta.${key}`)}
              {key === "reasoning" && caps.noReasoningWithTools
                ? ` · ${t("modelMeta.limited")}`
                : ""}
            </span>
          ))}
        {caps.toolSearch && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-[11px]">
            {t("modelMeta.toolSearch")}
          </span>
        )}
      </div>
      <CapabilityNotice
        caps={caps}
        target={data.connections[profile.providerId] ? profile : undefined}
      />

      {open && (
        <Dialog open onOpenChange={v => setOpen(v)}>
          <DialogContent
            overlayClassName="z-[80]"
            className="sm:max-w-lg max-h-[90vh] overflow-y-auto z-[90]"
          >
            <DialogHeader>
              <DialogTitle className="pr-6 break-all">{t("modelMeta.codex")}</DialogTitle>
              <DialogDescription className="text-xs">
                <span className="mb-1 block break-all">
                  {profile.providerId} / {profile.modelId}
                </span>
                {t("modelMeta.codexHint")}
              </DialogDescription>
            </DialogHeader>
            <ProfileEditor
              key={modelKey(profile)}
              profile={profile}
              connection={connection}
              toml={data.toml}
              bulkImage={bulkImage}
              onClose={() => setOpen(false)}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function ProfileEditor({
  profile,
  connection,
  toml,
  bulkImage,
  onClose,
}: {
  profile: ModelProfile;
  connection: ModelConnection;
  toml?: ModelProfilesResponse["toml"];
  bulkImage?: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const uid = useId();
  const client = useQueryClient();
  const { providerId, modelId } = profile;
  const codex = !!toml;
  const [draft, setDraft] = useState<CodexOverrides>(codex ? profile.codex : {});
  const [global, setGlobal] = useState(profile.global);
  const meta = { ...global, ...draft };
  const budget = codexBudget(meta, toml);
  const defaults = codexBudget({ ...meta, autoCompactTokenLimit: undefined });
  const save = useMutation({
    mutationFn: api.saveModelProfile,
    onSuccess: data => {
      client.setQueryData(modelProfilesKey, data);
      void client.invalidateQueries({ queryKey: ["clientConfig"] });
      onClose();
    },
  });
  const inherit = (key: keyof CodexOverrides) => {
    const next = { ...draft };
    delete next[key];
    setDraft(next);
  };
  function field(key: "contextWindow" | "maxInputTokens" | "autoCompactTokenLimit") {
    const auto = key === "autoCompactTokenLimit";
    const active = !codex || draft[key] !== undefined;
    const value = auto ? defaults.autoCompact : global[key];
    return (
      <div className="space-y-1.5">
        <Label className="text-xs" htmlFor={codex ? undefined : `${uid}-${key}`}>
          {codex && (
            <Checkbox
              checked={active}
              onCheckedChange={v => (v ? setDraft({ ...draft, [key]: value }) : inherit(key))}
            />
          )}
          {t(`modelMeta.${key}`)}
        </Label>
        <Input
          aria-label={t(`modelMeta.${key}`)}
          id={`${uid}-${key}`}
          type="number"
          className="h-8 font-mono text-xs"
          min={
            auto
              ? 1
              : key === "contextWindow"
                ? 100
                : Math.max(100, Math.ceil(meta.contextWindow / 100))
          }
          max={
            auto
              ? Math.min(defaults.effective, Math.floor(meta.contextWindow * 0.9))
              : key === "maxInputTokens"
                ? meta.contextWindow
                : 1000000000
          }
          disabled={!active}
          required={key !== "maxInputTokens"}
          placeholder={t("modelMeta.noCap")}
          value={
            active
              ? (meta[key] ?? "")
              : key === "maxInputTokens" && value
                ? Math.min(value, meta.contextWindow)
                : (value ?? "")
          }
          onChange={e => {
            const v = e.target.value === "" ? null : e.target.valueAsNumber;
            if (codex) setDraft({ ...draft, [key]: v });
            else setGlobal({ ...global, [key]: v });
          }}
        />
      </div>
    );
  }
  return (
    <form
      className="space-y-4"
      onSubmit={e => {
        e.preventDefault();
        if (codex) save.mutate({ providerId, modelId, scope: "codex", values: draft });
        else save.mutate({ providerId, modelId, scope: "global", values: global });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        {field("contextWindow")}
        {field("maxInputTokens")}
      </div>
      {codex && field("autoCompactTokenLimit")}
      <CapabilityFields
        modelId={modelId}
        connection={connection}
        global={global}
        codex={codex ? draft : undefined}
        bulkImage={bulkImage}
        change={(key, value) => {
          if (key === "toolSearch") {
            if (value === true) setDraft({ ...draft, toolSearch: true });
            else inherit(key);
          } else if (!codex) setGlobal({ ...global, [key]: value });
          else if (typeof value === "boolean") setDraft({ ...draft, [key]: value });
          else inherit(key);
        }}
      />
      {bulkImage !== undefined && (
        <p className="text-xs text-muted-foreground">{t("modelMeta.bulk")}</p>
      )}
      {codex && (
        <div className="rounded-md bg-muted p-3 space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            {(["effective", "autoCompact"] as const).map(k => (
              <div key={k}>
                <p className="text-muted-foreground">{t(`modelMeta.${k}`)}</p>
                <strong className="text-sm">
                  {Number.isFinite(budget[k]) ? fmt(budget[k]) : "—"}
                </strong>
              </div>
            ))}
          </div>
          {(toml.contextWindow || toml.autoCompactTokenLimit) && <p>{t("modelMeta.toml")}</p>}
          <p className="text-muted-foreground">{t("modelMeta.restart")}</p>
        </div>
      )}
      {save.error && <p className="text-destructive text-xs">{save.error.message}</p>}
      <DialogFooter className="sticky -bottom-4 flex-row flex-wrap items-center justify-end bg-popover py-3">
        <Button
          type="button"
          variant="ghost"
          className="mr-auto"
          size="sm"
          onClick={() => (codex ? setDraft({}) : setGlobal(defaultModelCapabilities(modelId)))}
        >
          {t(codex ? "modelMeta.reset" : "modelMeta.defaults")}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={save.isPending}>
          {t("common.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
