import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Orbit,
  Download,
  HardDrive,
  ShieldCheck,
  Power,
  Trash2,
  Loader2,
  FlaskConical,
} from "lucide-react";
import { api, museApi } from "@/api/client";
import { Button } from "@/components/ui/button";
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
import type { MuseStatus } from "@ccrelay/shared/muse";

const size = (bytes: number) => `${Math.round(bytes / 1048576)} MiB`;

export function Confirmation({
  title,
  hint,
  confirm,
  cancel,
}: {
  title: string;
  hint: string;
  confirm: () => void;
  cancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <AlertDialog
      open
      onOpenChange={v => {
        if (!v) cancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{hint}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={confirm}>
            {title}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ResourceActions({ state }: { state: MuseStatus }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const action = useMutation({
    mutationFn: museApi.action,
    onSuccess: s => client.setQueryData(["museStatus"], s),
  });
  const downloading = ["downloading", "verifying"].includes(state.phase);
  const pending = action.isPending || ["stopping", "removing"].includes(state.phase);
  if (
    !state.resources &&
    !downloading &&
    !pending &&
    !state.online &&
    !state.error &&
    !action.error
  )
    return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {pending && <Loader2 className="size-3.5 animate-spin" />}
      {(state.online || state.phase === "starting" || downloading) && (
        <Button
          size="sm"
          className="rounded-lg"
          variant="outline"
          disabled={pending}
          onClick={() => action.mutate({ action: "stop" })}
        >
          <Power />
          {t(downloading ? "muse.cancelDownload" : "muse.shutdown")}
        </Button>
      )}
      {!downloading && state.resources && (
        <Button
          size="sm"
          variant="ghost"
          className="rounded-lg text-muted-foreground hover:text-destructive"
          disabled={pending}
          onClick={() => setConfirm(true)}
        >
          <Trash2 />
          {t("muse.remove")}
        </Button>
      )}
      {confirm && (
        <Confirmation
          title={t("muse.remove")}
          hint={t("muse.removeHint")}
          cancel={() => setConfirm(false)}
          confirm={() => action.mutate({ action: "remove" })}
        />
      )}
      {action.error && (
        <span role="alert" className="text-destructive">
          {action.error.message}
        </span>
      )}
    </div>
  );
}

export function ExperimentSettings({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { data, error } = useQuery({
    queryKey: ["museStatus"],
    queryFn: museApi.status,
    refetchInterval: q => (q.state.data?.phase !== "idle" ? 1000 : 15000),
  });
  const toggle = useMutation({
    mutationFn: (value: boolean) =>
      api.patchConfig({ section: "experiments", data: { museAgent: value } }),
    onSuccess: () =>
      Promise.all(
        ["config", "museStatus"].map(key => client.invalidateQueries({ queryKey: [key] }))
      ),
  });
  return (
    <div className="space-y-2">
      <div className="flex items-center flex-wrap gap-2">
        <Checkbox
          id="muse-agent-enabled"
          checked={enabled}
          disabled={toggle.isPending}
          onCheckedChange={v => toggle.mutate(v === true)}
        />
        <Label className="cursor-pointer text-xs" htmlFor="muse-agent-enabled">
          Muse Code Agent
        </Label>
        <FlaskConical className="size-3.5 text-teal-400" />
        {data?.installed && (
          <span className="text-[11px] text-muted-foreground">
            v{data.version} · {size(data.bytes)}
          </span>
        )}
        <div className="ml-auto">{data && <ResourceActions state={data} />}</div>
      </div>
      <p className="text-[11px] text-muted-foreground leading-relaxed">{t("muse.settingsHint")}</p>
      {(toggle.error || error || data?.error) && (
        <p role="alert" className="text-xs text-destructive">
          {toggle.error?.message ?? error?.message ?? data?.error}
        </p>
      )}
    </div>
  );
}

export function Setup({ state }: { state: MuseStatus }) {
  const { t } = useTranslation();
  const install = useMutation({ mutationFn: museApi.action });
  const progress = state.bytes
    ? Math.min(100, Math.floor((100 * state.received) / state.bytes))
    : 0;
  return (
    <div className="min-h-0 flex-1 overflow-auto flex flex-col p-1 sm:p-5">
      <div className="m-auto w-full max-w-md shrink-0 overflow-hidden rounded-2xl border bg-card">
        <div className="bg-gradient-to-br from-teal-400/10 via-transparent to-transparent p-5 sm:p-7">
          <div className="mb-4 flex items-center gap-3">
            <div className="grid size-11 place-items-center rounded-xl border border-teal-300/20 bg-teal-300/10 text-teal-300">
              <Orbit className="size-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">Muse Code Agent</h2>
                <span className="text-[10px] text-teal-300 rounded-full bg-teal-300/10 px-2 py-0.5">
                  {t("muse.preview")}
                </span>
              </div>
              <p className="text-muted-foreground text-[11px]">
                Meta · SDK + Runtime · v{state.version}
              </p>
            </div>
          </div>
          <p className="leading-relaxed text-foreground/80">{t("muse.intro")}</p>
          <div className="my-5 grid gap-3 border-y py-4 text-[11px] leading-relaxed text-muted-foreground">
            <p className="flex gap-2">
              <HardDrive className="mt-0.5 size-4 shrink-0" />
              {state.supported
                ? t("muse.downloadHint", { size: size(state.bytes) })
                : t("muse.unsupported")}
            </p>
            <p className="flex gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0" />
              {t("muse.privacy")}
            </p>
          </div>
          {state.phase === "idle" ? (
            <Button
              className="w-full bg-teal-300 text-zinc-950 hover:bg-teal-200"
              disabled={!state.supported || install.isPending}
              onClick={() => install.mutate({ action: "install" })}
            >
              <Download />
              {t("muse.install")}
            </Button>
          ) : (
            <div className="space-y-2" role="status">
              <div className="flex justify-between">
                <span>{t(`muse.${state.phase}`)}</span>
                <span className="tabular-nums">
                  {size(state.received)} / {size(state.bytes)} · {progress}%
                </span>
              </div>
              <progress
                className="block h-1.5 w-full accent-teal-400"
                max={state.bytes}
                value={state.received}
              />
            </div>
          )}
          {(state.error || install.error) && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {state.error ?? install.error?.message}
            </p>
          )}
          <div className="mt-2 flex justify-end">
            <ResourceActions state={state} />
          </div>
        </div>
      </div>
    </div>
  );
}
