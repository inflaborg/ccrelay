import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Eye, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import type { ApiKeyListItem, StatsRange } from "@/types/api";
import { clientApiKeyReminderNeeded } from "@/features/client-config/ClientApiKeySection";
import { ApiKeyUsageDialog } from "./ApiKeyUsageDialog";

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

function formatLastUsed(ts: number | null, neverLabel: string): string {
  if (!ts) return neverLabel;
  return new Date(ts).toLocaleString();
}

export default function ApiKeys() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [enableConfirmOpen, setEnableConfirmOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ApiKeyListItem | null>(null);
  const [name, setName] = useState("");
  const [allowAll, setAllowAll] = useState(true);
  const [selectedProviders, setSelectedProviders] = useState<string[]>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<ApiKeyListItem | null>(null);
  const [usageTarget, setUsageTarget] = useState<ApiKeyListItem | null>(null);
  const [usageRange, setUsageRange] = useState<StatsRange>("7d");
  const [formError, setFormError] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [pendingGuideAfterCreate, setPendingGuideAfterCreate] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["apiKeys"],
    queryFn: () => api.getApiKeys(),
  });
  const { data: providersData } = useQuery({
    queryKey: ["providers"],
    queryFn: () => api.getProviders(),
  });
  const { data: clientConfig } = useQuery({
    queryKey: ["clientConfig"],
    queryFn: () => api.getClientConfig(),
    enabled: data?.enabled === true,
  });
  const showClientConfigReminder =
    data?.enabled === true &&
    clientConfig !== undefined &&
    clientApiKeyReminderNeeded(clientConfig);
  const providers = useMemo(() => providersData?.providers ?? [], [providersData?.providers]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["apiKeys"] });
    void queryClient.invalidateQueries({ queryKey: ["clientConfig"] });
  };

  const openCreate = () => {
    setEditing(null);
    setName("");
    setAllowAll(true);
    setSelectedProviders([]);
    setFormError(null);
    setEditorOpen(true);
  };

  const enableMutation = useMutation({
    mutationFn: (enabled: boolean) => api.setApiKeysEnabled(enabled),
    onSuccess: async (_result, enabled) => {
      invalidate();
      if (!enabled) {
        setGuideOpen(false);
        setPendingGuideAfterCreate(false);
        return;
      }
      const list = await api.getApiKeys();
      if (list.keys.some(key => key.enabled)) {
        setGuideOpen(true);
        return;
      }
      setPendingGuideAfterCreate(true);
      openCreate();
    },
  });
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editing) {
        return api.updateApiKey(editing.id, {
          name,
          allowAllProviders: allowAll,
          providers: allowAll ? [] : selectedProviders,
        });
      }
      return api.createApiKey({
        name,
        allowAllProviders: allowAll,
        providers: allowAll ? [] : selectedProviders,
      });
    },
    onSuccess: result => {
      invalidate();
      setEditorOpen(false);
      if (!editing && "key" in result && typeof result.key === "string") {
        const createdId = result.id;
        const createdKey = result.key;
        setRevealed(prev => ({ ...prev, [createdId]: createdKey }));
        if (pendingGuideAfterCreate) {
          setPendingGuideAfterCreate(false);
          setGuideOpen(true);
        }
      }
    },
    onError: err => {
      setFormError(err instanceof Error ? err.message : String(err));
    },
  });
  const toggleKeyMutation = useMutation({
    mutationFn: (item: ApiKeyListItem) => api.updateApiKey(item.id, { enabled: !item.enabled }),
    onSuccess: invalidate,
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteApiKey(id),
    onSuccess: () => {
      invalidate();
      setDeleteTarget(null);
    },
  });

  const openEdit = (item: ApiKeyListItem) => {
    setEditing(item);
    setName(item.name);
    setAllowAll(item.allowAllProviders);
    setSelectedProviders(item.providers);
    setFormError(null);
    setEditorOpen(true);
  };

  const reveal = async (id: string) => {
    if (revealed[id]) {
      setRevealed(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    const secret = await api.getApiKeySecret(id);
    setRevealed(prev => ({ ...prev, [id]: secret.key }));
  };

  const copySecret = async (id: string) => {
    const secret = revealed[id] ?? (await api.getApiKeySecret(id)).key;
    await navigator.clipboard.writeText(secret);
  };

  const providerLabel = useMemo(() => {
    const map = new Map(providers.map(p => [p.id, p.name]));
    return (id: string) => map.get(id) ?? id;
  }, [providers]);

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">{t("apiKeys.title")}</h2>
          <p className="text-xs text-muted-foreground">{t("apiKeys.subtitle")}</p>
        </div>
        <Button type="button" size="sm" className="h-8 text-xs gap-1" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />
          {t("apiKeys.create")}
        </Button>
      </div>

      {showClientConfigReminder && (
        <div
          role="alert"
          className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-xs text-amber-800 dark:text-amber-300">
            {t("apiKeys.clientConfigReminder")}
          </p>
          <Button
            type="button"
            size="sm"
            className="h-8 text-xs shrink-0"
            onClick={() => {
              window.location.hash = "clientConfig";
            }}
          >
            {t("apiKeys.goClientConfig")}
          </Button>
        </div>
      )}

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-sm">{t("apiKeys.enableTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0 space-y-2">
          <div className="flex items-start gap-2.5">
            <Checkbox
              id="api-keys-enabled"
              checked={data?.enabled === true}
              disabled={enableMutation.isPending || isLoading}
              onCheckedChange={checked => {
                if (checked === true) {
                  setEnableConfirmOpen(true);
                  return;
                }
                enableMutation.mutate(false);
              }}
            />
            <Label htmlFor="api-keys-enabled" className="text-xs font-normal leading-relaxed">
              {t("apiKeys.enableLabel")}
              <span className="text-muted-foreground"> {t("apiKeys.enableHint")}</span>
            </Label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="h-24 animate-pulse bg-muted m-4 rounded" />
          ) : (data?.keys.length ?? 0) === 0 ? (
            <p className="p-4 text-xs text-muted-foreground">{t("apiKeys.empty")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="text-left font-medium p-2">{t("apiKeys.col.name")}</th>
                    <th className="text-left font-medium p-2">{t("apiKeys.col.key")}</th>
                    <th className="text-left font-medium p-2">{t("apiKeys.col.providers")}</th>
                    <th className="text-left font-medium p-2">{t("apiKeys.col.status")}</th>
                    <th className="text-right font-medium p-2">{t("apiKeys.col.requests")}</th>
                    <th className="text-right font-medium p-2">{t("apiKeys.col.tokens")}</th>
                    <th className="text-left font-medium p-2">{t("apiKeys.col.lastUsed")}</th>
                    <th className="text-right font-medium p-2">{t("apiKeys.col.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.keys.map(item => (
                    <tr key={item.id} className="border-b last:border-0">
                      <td className="p-2 font-medium">{item.name}</td>
                      <td className="p-2 font-mono">
                        <div className="flex items-center gap-1">
                          <span>{revealed[item.id] ?? item.keyMasked}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={() => void reveal(item.id)}
                            title={t("apiKeys.view")}
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={() => void copySecret(item.id)}
                            title={t("apiKeys.copy")}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                      <td className="p-2">
                        {item.allowAllProviders
                          ? t("apiKeys.allProviders")
                          : item.providers.length === 0
                            ? t("apiKeys.noProviders")
                            : item.providers.map(providerLabel).join(", ")}
                      </td>
                      <td className="p-2">
                        <button
                          type="button"
                          onClick={() => toggleKeyMutation.mutate(item)}
                          className="inline-flex"
                        >
                          <Badge variant={item.enabled ? "default" : "secondary"}>
                            {item.enabled ? t("apiKeys.enabled") : t("apiKeys.disabled")}
                          </Badge>
                        </button>
                      </td>
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          className="underline-offset-2 hover:underline"
                          onClick={() => setUsageTarget(item)}
                        >
                          {item.requests.toLocaleString()}
                        </button>
                      </td>
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          className="underline-offset-2 hover:underline"
                          onClick={() => setUsageTarget(item)}
                        >
                          {formatTokens(
                            item.totalInputTokens + item.totalOutputTokens + item.totalCacheTokens
                          )}
                        </button>
                      </td>
                      <td className="p-2">{formatLastUsed(item.lastUsed, t("apiKeys.never"))}</td>
                      <td className="p-2">
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={() => openEdit(item)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={() => setDeleteTarget(item)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={enableConfirmOpen} onOpenChange={setEnableConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("apiKeys.enableConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("apiKeys.enableConfirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                enableMutation.mutate(true);
                setEnableConfirmOpen(false);
              }}
            >
              {t("apiKeys.enableConfirmAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={guideOpen} onOpenChange={setGuideOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("apiKeys.guideTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("apiKeys.guideBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("apiKeys.guideLater")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setGuideOpen(false);
                window.location.hash = "clientConfig";
              }}
            >
              {t("apiKeys.goClientConfig")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={editorOpen}
        onOpenChange={open => {
          setEditorOpen(open);
          if (!open) {
            setPendingGuideAfterCreate(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? t("apiKeys.editTitle") : t("apiKeys.createTitle")}</DialogTitle>
            <DialogDescription>{t("apiKeys.editorHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("apiKeys.col.name")}</Label>
              <Input value={name} onChange={e => setName(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="allow-all-providers"
                checked={allowAll}
                onCheckedChange={checked => setAllowAll(checked === true)}
              />
              <Label htmlFor="allow-all-providers" className="text-xs font-normal">
                {t("apiKeys.allProviders")}
              </Label>
            </div>
            {!allowAll && (
              <div className="space-y-1.5 max-h-48 overflow-y-auto border rounded-md p-2">
                {providers.map(p => (
                  <div key={p.id} className="flex items-center gap-2">
                    <Checkbox
                      id={`provider-${p.id}`}
                      checked={selectedProviders.includes(p.id)}
                      onCheckedChange={checked => {
                        setSelectedProviders(prev =>
                          checked === true ? [...prev, p.id] : prev.filter(id => id !== p.id)
                        );
                      }}
                    />
                    <Label htmlFor={`provider-${p.id}`} className="text-xs font-normal">
                      {p.name} <span className="text-muted-foreground">({p.id})</span>
                    </Label>
                  </div>
                ))}
              </div>
            )}
            {formError && <p className="text-xs text-destructive">{formError}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setEditorOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!name.trim() || saveMutation.isPending}
              onClick={() => {
                setFormError(null);
                saveMutation.mutate();
              }}
            >
              {saveMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={open => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("apiKeys.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("apiKeys.deleteBody", { name: deleteTarget?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
              }}
            >
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ApiKeyUsageDialog
        open={Boolean(usageTarget)}
        onOpenChange={open => !open && setUsageTarget(null)}
        apiKey={usageTarget}
        range={usageRange}
        onRangeChange={setUsageRange}
      />
    </div>
  );
}
