import { useTranslation } from "react-i18next";
import { KeyRound, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/select-field";
import type { ClientConfigGetResponse, ClientConfigItem } from "@/types/api";

const actionButton = "h-8 text-xs gap-1";
const actionIcon = "h-3.5 w-3.5";

export const CLIENT_API_KEY_SECTION_ID = "client-api-key-section";

type ClientTarget = "claudeDesktop" | "claudeCode" | "codex";

type ClientRow = {
  target: ClientTarget;
  nameKey: string;
  item: ClientConfigItem | null | undefined;
  baseUrlKey: string;
  keyField: string;
};

function fieldOk(item: ClientConfigItem | null | undefined, key: string): boolean {
  return Boolean(item?.fields?.some(field => field.key === key && field.ok));
}

function clientConfigured(row: ClientRow): boolean {
  return fieldOk(row.item, row.baseUrlKey);
}

function clientKeyWritten(row: ClientRow): boolean {
  if (!row.item) {
    return false;
  }
  if (row.item.apiKeySetup === "valid_key") {
    return true;
  }
  if (row.item.apiKeySetup === "sealed") {
    return fieldOk(row.item, row.keyField);
  }
  if (row.item.apiKeyName) {
    return true;
  }
  return fieldOk(row.item, row.keyField);
}

function clientNeedsKeyAttention(row: ClientRow): boolean {
  const setup = row.item?.apiKeySetup;
  if (setup === "not_configured" || setup === "missing_key" || setup === "invalid_key") {
    return true;
  }
  if (setup === "sealed") {
    return !fieldOk(row.item, row.keyField);
  }
  if (setup === "valid_key") {
    return false;
  }
  return clientConfigured(row) && !clientKeyWritten(row);
}

function clientRows(data: ClientConfigGetResponse): ClientRow[] {
  return (
    [
      {
        target: "claudeDesktop",
        nameKey: "clientConfig.claudeDesktop.name",
        item: data.claudeDesktop,
        baseUrlKey: "inferenceGatewayBaseUrl",
        keyField: "inferenceGatewayApiKey",
      },
      {
        target: "claudeCode",
        nameKey: "clientConfig.claudeCode.name",
        item: data.claudeCode,
        baseUrlKey: "ANTHROPIC_BASE_URL",
        keyField: "ANTHROPIC_AUTH_TOKEN",
      },
      {
        target: "codex",
        nameKey: "clientConfig.codex.name",
        item: data.codex,
        baseUrlKey: "model_providers.ccrelay.base_url",
        keyField: "model_providers.ccrelay.experimental_bearer_token",
      },
    ] satisfies ClientRow[]
  ).filter(row => row.item !== null);
}

/** Show the section while any client still needs configuration or a usable key. */
export function clientApiKeySectionNeeded(data: ClientConfigGetResponse): boolean {
  if (data.apiKeysEnabled !== true) {
    return false;
  }
  const enabledKeys = (data.apiKeys ?? []).filter(key => key.enabled);
  if (enabledKeys.length === 0) {
    return true;
  }
  return clientRows(data).some(clientNeedsKeyAttention);
}

/**
 * API Keys page reminder. Sealed Claude Desktop keys are not judged here.
 * Remind only for unconfigured clients, missing keys, or plaintext keys that no longer match.
 */
export function clientApiKeyReminderNeeded(data: ClientConfigGetResponse): boolean {
  if (data.apiKeysEnabled !== true) {
    return false;
  }
  return clientRows(data).some(row => {
    const setup = row.item?.apiKeySetup;
    return setup === "not_configured" || setup === "missing_key" || setup === "invalid_key";
  });
}

export default function ClientApiKeySection({
  data,
  selectedApiKeyId,
  onSelectApiKeyId,
  writingTarget,
  writeAllPending,
  writeError,
  selectHint,
  onWrite,
  onWriteAll,
}: {
  data: ClientConfigGetResponse;
  selectedApiKeyId: string;
  onSelectApiKeyId: (id: string) => void;
  writingTarget: ClientTarget | "all" | null;
  writeAllPending: boolean;
  writeError: string | null;
  selectHint: boolean;
  onWrite: (target: ClientTarget) => void;
  onWriteAll: () => void;
}) {
  const { t } = useTranslation();
  const enabledKeys = (data.apiKeys ?? []).filter(key => key.enabled);
  const rows = clientRows(data);

  const configuredRows = rows.filter(clientConfigured);
  const busy = writingTarget !== null || writeAllPending;

  const keyLabel = (key: (typeof enabledKeys)[number]) => {
    const scope = key.allowAllProviders
      ? t("apiKeys.allProviders")
      : (key.providers?.length ?? 0) === 0
        ? t("apiKeys.noProviders")
        : key.providers?.join(", ");
    return `${key.name} · ${scope}`;
  };

  const statusText = (row: ClientRow) => {
    const setup = row.item?.apiKeySetup;
    if (setup === "not_configured" || !clientConfigured(row)) {
      return t("clientConfig.apiKey.statusNotConfigured");
    }
    if (setup === "sealed" || row.item?.apiKeySealed) {
      return row.item?.apiKeyName
        ? t("clientConfig.apiKey.statusSealed", { name: row.item.apiKeyName })
        : t("clientConfig.apiKey.statusSealedUnknown");
    }
    if (setup === "invalid_key") {
      return t("clientConfig.apiKey.statusInvalid");
    }
    if ((setup === "valid_key" || clientKeyWritten(row)) && row.item?.apiKeyName) {
      return t("clientConfig.apiKey.statusWritten", { name: row.item.apiKeyName });
    }
    return t("clientConfig.apiKey.statusNotWritten");
  };

  return (
    <div
      id={CLIENT_API_KEY_SECTION_ID}
      role="region"
      aria-label={t("clientConfig.apiKey.sectionTitle")}
      className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2.5 space-y-2.5"
    >
      <div className="flex items-start gap-2 min-w-0">
        <TriangleAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
            {t("clientConfig.apiKey.sectionTitle")}
          </p>
          <p className="text-xs text-amber-700/90 dark:text-amber-400/90">
            {t("clientConfig.apiKey.sectionHint")}
          </p>
        </div>
      </div>

      {enabledKeys.length === 0 ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-amber-800 dark:text-amber-300">
            {t("clientConfig.apiKey.noKeys")}
          </p>
          <Button
            type="button"
            size="sm"
            className={`${actionButton} shrink-0`}
            onClick={() => {
              window.location.hash = "apiKeys";
            }}
          >
            <KeyRound className={actionIcon} />
            {t("clientConfig.apiKey.goCreate")}
          </Button>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("clientConfig.apiKey.label")}</Label>
            <SelectField
              value={selectedApiKeyId}
              onChange={onSelectApiKeyId}
              placeholder={t("clientConfig.apiKey.placeholder")}
              options={enabledKeys.map(key => ({ value: key.id, label: keyLabel(key) }))}
              triggerClassName="h-8 text-xs"
            />
            {selectHint ? (
              <p className="text-xs text-destructive">{t("clientConfig.apiKey.selectFirst")}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            {rows.map(row => {
              const configured = clientConfigured(row);
              const written = clientKeyWritten(row);
              return (
                <div
                  key={row.target}
                  className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between rounded-md border border-border/40 bg-background/60 px-2 py-1.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium">{t(row.nameKey)}</p>
                    <p className="text-xs text-muted-foreground">{statusText(row)}</p>
                  </div>
                  {written ? null : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className={`${actionButton} shrink-0`}
                      disabled={!configured || !selectedApiKeyId || busy}
                      onClick={() => onWrite(row.target)}
                    >
                      {writingTarget === row.target ? (
                        <Loader2 className={`${actionIcon} animate-spin`} />
                      ) : null}
                      {t("clientConfig.apiKey.write")}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">{t("clientConfig.apiKey.restartHint")}</p>
            <Button
              type="button"
              size="sm"
              className={`${actionButton} shrink-0`}
              disabled={!selectedApiKeyId || configuredRows.length === 0 || busy}
              onClick={onWriteAll}
            >
              {writeAllPending ? <Loader2 className={`${actionIcon} animate-spin`} /> : null}
              {t("clientConfig.apiKey.writeAll")}
            </Button>
          </div>
        </>
      )}

      {writeError ? <p className="text-xs text-destructive">{writeError}</p> : null}
    </div>
  );
}
