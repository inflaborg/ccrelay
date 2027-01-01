import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { resolveModelCapabilities, modelConnection } from "@ccrelay/model-meta";
import { isGoogleAIPlatform } from "@ccrelay/shared/googleAIPlatform";
import type { Provider, SmartRoutingCatalogEntry } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { RuleTestDialog } from "../providers/RuleTestDialog";
import { useModelProfiles, findProfile } from "./profiles";
import { featureKeys, wireNames } from "./CapabilityFields";

export function ModelMatrix({
  providers,
  entries,
  onClose,
}: {
  providers: Provider[];
  entries: SmartRoutingCatalogEntry[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { data, error } = useModelProfiles();
  const [search, setSearch] = useState("");
  const [test, setTest] = useState<{ provider: Provider; modelId: string }>();
  const ids = useMemo(() => (test ? [test.modelId] : []), [test]);
  const rows = useMemo(() => {
    if (!data) return [];
    const rows = [];
    for (const provider of providers) {
      if (!provider.enabled) continue;
      const models = new Set(
        entries.filter(e => e.providerId === provider.id).map(e => e.upstreamModelId)
      );
      if (!models.size)
        for (const line of provider.customModelsList ?? []) models.add(line.split(";")[0].trim());
      if (!models.size)
        for (const profile of data.profiles)
          if (profile.providerId === provider.id) models.add(profile.modelId);
      const connection = data.connections[provider.id] ?? modelConnection(provider);
      for (const modelId of models) {
        if (
          !`${provider.name} ${provider.id} ${modelId}`.toLowerCase().includes(search.toLowerCase())
        )
          continue;
        const profile = findProfile(data, { providerId: provider.id, modelId });
        const caps = resolveModelCapabilities(modelId, connection, profile.global);
        rows.push({
          provider,
          modelId,
          caps,
          window: profile.global.contextWindow,
          wire: connection.nativeGemini ? "Vertex AI" : wireNames[connection.wire],
        });
      }
    }
    return rows;
  }, [data, entries, providers, search]);
  return (
    <Dialog
      open
      onOpenChange={o => {
        if (!o) onClose();
      }}
    >
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t("diagnostics.matrix")}</DialogTitle>
          <DialogDescription>{t("diagnostics.matrixHint")}</DialogDescription>
        </DialogHeader>
        <Input
          type="search"
          className="shrink-0 text-xs"
          placeholder={t("diagnostics.search")}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <div className="min-h-0 overflow-auto rounded-md border">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="sticky top-0 z-10 bg-card">
              <tr>
                {[
                  t("logs.table.header.provider"),
                  t("modelMeta.id"),
                  t("modelMeta.contextWindow"),
                  ...featureKeys.map(k => t(`modelMeta.${k}`)),
                  t("diagnostics.verify"),
                ].map(text => (
                  <th className="p-2 font-medium" key={text}>
                    {text}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ provider, modelId, caps, window, wire }) => (
                <tr className="border-t" key={JSON.stringify([provider.id, modelId])}>
                  <td className="p-2">
                    {provider.name}
                    <div className="text-[10px] text-muted-foreground">{wire}</div>
                  </td>
                  <td className="p-2 font-mono">{modelId}</td>
                  <td className="p-2 tabular-nums">{window.toLocaleString()}</td>
                  {featureKeys.map(key => (
                    <td key={key} className="p-2 text-center">
                      {caps[key] === null ? "?" : caps[key] ? "✓" : "—"}
                    </td>
                  ))}
                  <td className="p-2">
                    <Button
                      disabled={
                        !provider.apiKey ||
                        !provider.baseUrl ||
                        isGoogleAIPlatform(provider.baseUrl)
                      }
                      size="xs"
                      variant="outline"
                      onClick={() => setTest({ provider, modelId })}
                    >
                      {t("diagnostics.verify")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <p className="p-3 text-xs text-muted-foreground">
              {error?.message ?? t(data ? "common.na" : "modelMeta.loading")}
            </p>
          )}
        </div>
        {test && (
          <RuleTestDialog
            open
            onOpenChange={open => {
              if (!open) setTest(undefined);
            }}
            variant={{
              id: test.provider.id,
              name: test.provider.name,
              baseUrl: test.provider.baseUrl ?? "",
              providerType: test.provider.providerType,
              platformRule: test.provider.platformRule,
            }}
            apiKey=""
            providerId={test.provider.id}
            modelIds={ids}
            fingerprint={JSON.stringify([test.provider.id, test.modelId])}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
