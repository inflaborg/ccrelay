import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { useTranslation } from "react-i18next";
import { Info, TriangleAlert } from "lucide-react";
import {
  resolveModelCapabilities,
  type ModelConnection,
  type ModelIdentity,
  type ModelCapabilities,
  type CodexOverrides,
  type ToolScope,
} from "@ccrelay/model-meta";

export const featureKeys = ["image", "reasoning", "tools", "parallelTools"] as const;
type Resolved = ReturnType<typeof resolveModelCapabilities>;
export const wireNames = {
  responses: "Responses API",
  chat: "Chat Completions",
  anthropic: "Messages API",
};

export function CapabilityNotice({ caps, target }: { caps: Resolved; target?: ModelIdentity }) {
  const { t } = useTranslation();
  const reason = caps.requiresResponses
    ? "requiresResponses"
    : caps.noReasoningWithTools
      ? "noReasoning"
      : caps.preferResponses
        ? "preferResponses"
        : undefined;
  if (!reason)
    return caps.gateway ? (
      <p className="text-[11px] text-muted-foreground">{t("modelMeta.gateway")}</p>
    ) : null;
  const Icon = caps.requiresResponses ? TriangleAlert : Info;
  return (
    <div
      className={`flex items-start gap-2 rounded-md border px-3 py-2 text-xs leading-relaxed ${caps.requiresResponses ? "border-amber-500/35 bg-amber-500/5" : "bg-muted/40"}`}
    >
      <Icon
        className={`mt-0.5 size-3.5 shrink-0 ${caps.requiresResponses ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}
      />
      <div>
        <p>{t(`modelMeta.${reason}`)}</p>
        {target && (
          <a
            className="mt-1 inline-block font-medium underline underline-offset-2"
            href={`#providers?${new URLSearchParams({ edit: target.providerId, model: target.modelId })}`}
          >
            {t("modelMeta.checkProvider")}
          </a>
        )}
      </div>
    </div>
  );
}

export function CapabilityFields({
  modelId,
  connection,
  global,
  codex,
  bulkImage,
  change,
  onToolSearchChange,
}: {
  modelId: string;
  connection: ModelConnection;
  global: ModelCapabilities;
  codex?: CodexOverrides;
  bulkImage?: boolean;
  onToolSearchChange?: (enabled: boolean) => void;
  change: (key: (typeof featureKeys)[number], value: ToolScope) => void;
}) {
  const { t } = useTranslation();
  const hintId = useId();
  const caps = resolveModelCapabilities(modelId, connection, global, codex, bulkImage);
  const state = (enabled: boolean | null) =>
    t(`modelMeta.${enabled === null ? "unknown" : enabled ? "available" : "unavailable"}`);
  const matrix = (["responses", "chat"] as const).map(wire =>
    resolveModelCapabilities(modelId, { ...connection, wire }, global)
  );
  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h4 className="font-medium">{t("modelMeta.features")}</h4>
        <span className="text-muted-foreground">{wireNames[connection.wire]}</span>
      </div>
      <div className="divide-y rounded-md border px-3">
        {featureKeys.map(key => {
          const tool = key === "tools" || key === "parallelTools";
          const blocked =
            tool && (caps.requiresResponses || (key === "parallelTools" && caps.tools === false));
          const value = codex ? (codex[key] ?? "auto") : global[key];
          const restricted = key === "reasoning" && caps.reasoning && caps.noReasoningWithTools;
          return (
            <label
              key={key}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              <span>{t(`modelMeta.${key}`)}</span>
              <span
                className={`row-start-2 sm:row-start-auto ${restricted || caps[key] === null ? "text-muted-foreground" : caps[key] ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}
              >
                {restricted ? t("modelMeta.limited") : state(caps[key])}
              </span>
              <select
                aria-label={t(`modelMeta.${key}`)}
                className="col-start-2 row-span-2 row-start-1 h-7 w-28 max-w-full rounded-md border border-input bg-background px-1.5 text-xs sm:col-start-3 sm:row-span-1 sm:w-36"
                value={String(value)}
                onChange={e => {
                  const v = e.target.value;
                  change(key, v === "true" || v === "false" ? v === "true" : (v as ToolScope));
                }}
              >
                {(codex || tool) && <option value="auto">{t("modelMeta.auto")}</option>}
                <option value="true" disabled={!!codex && blocked}>
                  {t(codex ? "modelMeta.on" : "modelMeta.supported")}
                </option>
                {!codex && tool && connection.wire !== "anthropic" && (
                  <>
                    <option value="responses">{t("modelMeta.responsesOnly")}</option>
                    <option value="chat">{t("modelMeta.chatOnly")}</option>
                  </>
                )}
                <option value="false">
                  {t(codex ? "modelMeta.off" : "modelMeta.unsupported")}
                </option>
                {!codex && tool && <option value="unknown">{t("modelMeta.unknown")}</option>}
              </select>
            </label>
          );
        })}
        {codex && onToolSearchChange && (
          <div className="space-y-1 py-2.5">
            <label className="flex items-center gap-2 font-medium">
              <Checkbox
                aria-describedby={hintId}
                checked={codex.toolSearch === true}
                disabled={!caps.canTryToolSearch && !codex.toolSearch}
                onCheckedChange={value => onToolSearchChange(value === true)}
              />
              {t("modelMeta.toolSearch")}
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                {t("modelMeta.experimental")}
              </span>
            </label>
            <p id={hintId} className="pl-6 text-[11px] leading-relaxed text-muted-foreground">
              {t(caps.canTryToolSearch ? "modelMeta.toolSearchHint" : "modelMeta.toolSearchPaused")}
            </p>
          </div>
        )}
      </div>
      <CapabilityNotice caps={caps} />
      {!codex && connection.wire !== "anthropic" && (
        <details className="text-muted-foreground">
          <summary className="cursor-pointer py-1">{t("modelMeta.compare")}</summary>
          <table className="mt-1 w-full text-left text-[11px]">
            <thead>
              <tr>
                <th></th>
                <th>Responses</th>
                <th>Chat</th>
              </tr>
            </thead>
            <tbody>
              {featureKeys.map(key => (
                <tr key={key} className="border-t">
                  <td className="py-1.5">{t(`modelMeta.${key}`)}</td>
                  {matrix.map((c, i) => (
                    <td key={i}>
                      {key === "reasoning" && c.reasoning && c.noReasoningWithTools
                        ? t("modelMeta.limited")
                        : state(c[key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {matrix[1].noReasoningWithTools && <p>{t("modelMeta.noReasoning")}</p>}
        </details>
      )}
    </div>
  );
}
