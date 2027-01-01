import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import type { useLogLimits } from "./useLogLimits";
import { fields } from "./useLogLimits";

export function LogStorage({
  limits,
  sqlite,
  busy,
}: {
  limits: ReturnType<typeof useLogLimits>;
  sqlite: boolean;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const { data, error } = useQuery({
    queryKey: ["logStorage"],
    queryFn: () => api.logStorage(),
    refetchInterval: 30000,
    retry: false,
  });
  const clean = useMutation({
    mutationFn: () => api.logStorage(true),
    onSuccess: result => {
      client.setQueryData(["logStorage"], result);
      for (const key of ["logs", "logDetail", "stats", "provider-stats", "providers-health"])
        void client.invalidateQueries({ queryKey: [key] });
    },
  });
  const used = data?.liveBytes === undefined ? undefined : data.liveBytes / 1048576;
  return (
    <div className="space-y-2 border-t pt-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{t("storage.title")}</span>
        {data && (
          <span className="text-muted-foreground tabular-nums">
            {t("storage.count", { count: data.count })}
            {used !== undefined && ` · ${used.toFixed(1)} MiB`}
            {data.oldest != null &&
              ` · ${t("storage.oldest")} ${new Date(data.oldest).toLocaleDateString()}`}
          </span>
        )}
      </div>
      {used !== undefined && limits.retention.maxSizeMB > 0 && (
        <progress
          className="block w-full h-1.5 accent-primary"
          aria-label={t("storage.maxSizeMB")}
          value={used}
          max={limits.retention.maxSizeMB}
        />
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {fields.map(key =>
          key === "maxSizeMB" && !sqlite ? null : (
            <div key={key} className="space-y-1">
              <Label htmlFor={`limit-${key}`} className="text-[11px]">
                {t(`storage.${key}`)}
              </Label>
              <Input
                className="font-mono text-xs"
                id={`limit-${key}`}
                type="number"
                min={0}
                step={key === "maxRows" ? 1 : "any"}
                value={limits.values[key]}
                disabled={busy}
                onChange={event => limits.change(key, event.target.value)}
              />
            </div>
          )
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">{t("storage.hint")}</p>
      {!limits.valid && (
        <p role="alert" className="text-destructive">
          {t("storage.invalid")}
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <details className="min-w-0 flex-1 text-[11px] text-muted-foreground">
          <summary className="cursor-pointer">{t("storage.history")}</summary>
          {data?.history.length
            ? data.history.map(row => (
                <p key={row.time} className="mt-1 tabular-nums">
                  {new Date(row.time).toLocaleString()} ·{" "}
                  {t(row.manual ? "storage.manual" : "storage.auto")} ·{" "}
                  {t("storage.report", {
                    age: row.deletedByAge,
                    rows: row.deletedByRows,
                    size: row.deletedBySize,
                    metrics: row.deletedMetrics ?? 0,
                  })}
                </p>
              ))
            : t("common.na")}
        </details>
        <Button
          variant="outline"
          size="sm"
          disabled={!data || busy || limits.dirty || data.running || clean.isPending}
          onClick={() => setConfirm(true)}
        >
          {t("storage.clean")}
        </Button>
      </div>
      {(error || clean.isError) && (
        <p role="alert" className="text-destructive">
          {t("storage.unavailable")}
        </p>
      )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("storage.clean")}</AlertDialogTitle>
            <AlertDialogDescription>{t("storage.confirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => clean.mutate()}>
              {t("storage.clean")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
