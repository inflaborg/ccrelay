import { useId, useState } from "react";
import { Tooltip } from "radix-ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
const codexFeatureKeys = [...featureKeys, "toolSearch"] as const;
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

function ToolSearchHint({ available }: { available: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Tooltip.Provider delayDuration={200}>
      <Tooltip.Root disableHoverableContent open={open} onOpenChange={setOpen}>
        <Tooltip.Trigger
          type="button"
          aria-label={`${t("modelMeta.toolSearch")} · supports_search_tool`}
          className="inline-flex size-5 shrink-0 cursor-help items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          onClick={event => {
            event.preventDefault();
            setOpen(true);
          }}
        >
          <Info className="size-3.5" />
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={5}
            collisionPadding={12}
            className="z-[110] max-w-64 rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
          >
            <code className="block mb-1 font-medium">supports_search_tool</code>
            <span className="text-muted-foreground">
              {t("modelMeta.toolSearchHint")} {!available && t("modelMeta.toolSearchPaused")}
            </span>
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

export function CapabilityFields({
  modelId,
  connection,
  global,
  codex,
  bulkImage,
  change,
}: {
  modelId: string;
  connection: ModelConnection;
  global: ModelCapabilities;
  codex?: CodexOverrides;
  bulkImage?: boolean;
  change: (key: (typeof codexFeatureKeys)[number], value: ToolScope) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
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
        <span className="text-muted-foreground">
          {connection.nativeGemini ? "Gemini · Vertex AI" : wireNames[connection.wire]}
        </span>
      </div>
      <div className="divide-y rounded-md border px-3">
        {(codex ? codexFeatureKeys : featureKeys).map(key => {
          const search = key === "toolSearch";
          const tool = key === "tools" || key === "parallelTools";
          const blocked = search
            ? !caps.canTryToolSearch
            : tool && (caps.requiresResponses || (key === "parallelTools" && caps.tools === false));
          const value = search
            ? codex?.toolSearch === true
            : codex
              ? (codex[key] ?? "auto")
              : global[key];
          const status = search ? (caps.canTryToolSearch ? null : false) : caps[key];
          const restricted = key === "reasoning" && caps.reasoning && caps.noReasoningWithTools;
          return (
            <div
              key={key}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              <span className="flex items-center gap-0.5">
                <label htmlFor={`${id}-${key}`}>{t(`modelMeta.${key}`)}</label>
                {search && <ToolSearchHint available={caps.canTryToolSearch} />}
              </span>
              <span
                className={`row-start-2 sm:row-start-auto ${restricted || status === null ? "text-muted-foreground" : status ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}
              >
                {restricted ? t("modelMeta.limited") : state(status)}
              </span>
              <Select
                value={String(value)}
                disabled={search && blocked && !value}
                onValueChange={v =>
                  change(key, v === "true" || v === "false" ? v === "true" : (v as ToolScope))
                }
              >
                <SelectTrigger
                  id={`${id}-${key}`}
                  size="sm"
                  className="col-start-2 row-span-2 row-start-1 w-28 max-w-full sm:col-start-3 sm:row-span-1 sm:w-36"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="z-[100]">
                  {!search && (codex || tool) && (
                    <SelectItem value="auto">{t("modelMeta.auto")}</SelectItem>
                  )}
                  <SelectItem value="true" disabled={!!codex && blocked}>
                    {t(codex ? "modelMeta.on" : "modelMeta.supported")}
                  </SelectItem>
                  {!codex && tool && connection.wire !== "anthropic" && (
                    <>
                      <SelectItem value="responses">{t("modelMeta.responsesOnly")}</SelectItem>
                      <SelectItem value="chat">{t("modelMeta.chatOnly")}</SelectItem>
                    </>
                  )}
                  <SelectItem value="false">
                    {t(codex ? "modelMeta.off" : "modelMeta.unsupported")}
                  </SelectItem>
                  {!codex && tool && (
                    <SelectItem value="unknown">{t("modelMeta.unknown")}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>
      <CapabilityNotice caps={caps} />
      {!codex && !connection.nativeGemini && connection.wire !== "anthropic" && (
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
