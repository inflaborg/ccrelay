import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SelectField } from "@/components/select-field";
import { api } from "@/api/client";
import type { RuleTestEvent, WizardEndpointVariantInput } from "@/types/api";
import { isPlatformRuleSetting, type PlatformRuleSetting } from "@ccrelay/shared/platformRules";

export interface RuleTestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variant: WizardEndpointVariantInput | null;
  apiKey: string;
  providerId?: string;
  modelIds: string[];
  fingerprint: string;
  onAdopt?: (rule: PlatformRuleSetting) => void;
}

export function RuleTestDialog({
  open,
  onOpenChange,
  variant,
  apiKey,
  providerId,
  modelIds,
  fingerprint,
  onAdopt,
}: RuleTestDialogProps) {
  const { t } = useTranslation();
  const [modelId, setModelId] = useState(modelIds[0] ?? "");
  const [includeWebSearch, setIncludeWebSearch] = useState(variant?.providerType === "anthropic");
  const [running, setRunning] = useState(false);
  const [events, setEvents] = useState<RuleTestEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const startedFingerprint = useRef(fingerprint);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      setRunning(false);
      return;
    }
    setModelId(modelIds[0] ?? "");
    setIncludeWebSearch(variant?.providerType === "anthropic");
    setEvents([]);
    setError(null);
    setStale(false);
    startedFingerprint.current = fingerprint;
  }, [open, modelIds, variant?.providerType, fingerprint]);

  useEffect(() => {
    if (events.length > 0 && fingerprint !== startedFingerprint.current) {
      setStale(true);
    }
  }, [fingerprint, events.length]);

  const done = events.find(
    (event): event is Extract<RuleTestEvent, { type: "done" }> => event.type === "done"
  );
  const caseEvents = events.filter(
    (event): event is Extract<RuleTestEvent, { type: "case" }> => event.type === "case"
  );
  const start = events.find(
    (event): event is Extract<RuleTestEvent, { type: "start" }> => event.type === "start"
  );

  const grouped = useMemo(() => {
    const map = new Map<string, typeof caseEvents>();
    for (const event of caseEvents) {
      const list = map.get(event.rule) ?? [];
      list.push(event);
      map.set(event.rule, list);
    }
    return map;
  }, [caseEvents]);

  const missing = !variant?.baseUrl.trim()
    ? t("providers.ruleTest.needUrl")
    : !apiKey.trim() && !providerId
      ? t("providers.ruleTest.needKey")
      : modelIds.length === 0
        ? t("providers.ruleTest.needModel")
        : null;

  const run = async () => {
    if (!variant || missing) {
      return;
    }
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setEvents([]);
    setError(null);
    setStale(false);
    startedFingerprint.current = fingerprint;
    try {
      await api.wizardRuleTest(
        {
          apiKey: apiKey.trim() || undefined,
          providerId,
          modelId,
          variant,
          includeWebSearch,
        },
        ac.signal,
        event => setEvents(prev => [...prev, event])
      );
    } catch (e) {
      if (!ac.signal.aborted) {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setRunning(false);
    }
  };

  const adoptRule: PlatformRuleSetting | undefined =
    done?.rule && isPlatformRuleSetting(done.rule) ? done.rule : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next) {
          abortRef.current?.abort();
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[90vh] w-full max-w-lg flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="shrink-0 space-y-1 border-b px-6 pb-4 pt-6 text-left">
          <DialogTitle>{t("providers.ruleTest.title")}</DialogTitle>
          <DialogDescription>{t("providers.ruleTest.costHint")}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 py-4">
          {missing ? <p className="text-xs text-destructive">{missing}</p> : null}
          <div className="space-y-1">
            <Label className="text-xs font-medium">{t("providers.ruleTest.model")}</Label>
            <SelectField
              value={modelId}
              options={modelIds.map(id => ({ value: id, label: id }))}
              onChange={setModelId}
              className="h-8 text-xs"
            />
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id="rule-test-web-search"
              checked={includeWebSearch}
              onCheckedChange={checked => setIncludeWebSearch(checked === true)}
              className="mt-0.5"
            />
            <div>
              <Label htmlFor="rule-test-web-search" className="text-xs font-medium">
                {t("providers.ruleTest.webSearch")}
              </Label>
              <p className="text-[10px] text-muted-foreground">
                {t("providers.ruleTest.webSearchHelp")}
              </p>
            </div>
          </div>
          {running ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t("providers.ruleTest.progress", {
                done: caseEvents.length,
                total: start ? start.candidates.length * 2 : "?",
              })}
            </p>
          ) : null}
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          {done ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">
                {t(`providers.ruleTest.outcome.${done.outcome}`, {
                  rule: done.rule ? t(`providers.platformRule.ids.${done.rule}`) : "",
                })}
              </p>
              <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                {done.reasons.map(reason => (
                  <li key={reason}>
                    {t(`providers.ruleTest.reason.${reason}`, { defaultValue: reason })}
                  </li>
                ))}
              </ul>
              {stale ? (
                <p className="text-xs text-amber-600 dark:text-amber-500">
                  {t("providers.ruleTest.stale")}
                </p>
              ) : null}
              <details open={!onAdopt} className="rounded-md border border-border/60 px-3 py-2">
                <summary className="cursor-pointer text-xs font-medium">
                  {t("providers.ruleTest.details")}
                </summary>
                <div className="mt-2 space-y-2">
                  {[...grouped.entries()].map(([rule, rows]) => (
                    <div key={rule}>
                      <div className="text-xs font-medium">
                        {t(`providers.platformRule.ids.${rule}`)}
                      </div>
                      {rows.map(row => (
                        <div
                          key={`${row.rule}-${row.case}`}
                          className="text-[10px] text-muted-foreground"
                        >
                          {t(`providers.ruleTest.case.${row.case}`)}:{" "}
                          {t(`providers.ruleTest.status.${row.status}`)}
                          {row.reason
                            ? ` — ${t(`providers.ruleTest.reason.${row.reason}`, { defaultValue: row.reason })}`
                            : ""}
                          {row.upstreamError ? ` (${row.upstreamError})` : ""}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </details>
            </div>
          ) : null}
        </div>
        <DialogFooter className="mx-0 mb-0 shrink-0 border-t px-6 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              abortRef.current?.abort();
              onOpenChange(false);
            }}
          >
            {running ? t("providers.ruleTest.cancel") : t("common.cancel")}
          </Button>
          {!done ? (
            <Button
              type="button"
              size="sm"
              disabled={Boolean(missing) || running || !modelId}
              onClick={() => void run()}
            >
              {t("providers.ruleTest.start")}
            </Button>
          ) : onAdopt ? (
            <Button
              type="button"
              size="sm"
              disabled={
                !adoptRule || stale || done.outcome === "no_match" || done.outcome === "unreachable"
              }
              onClick={() => {
                if (adoptRule) {
                  onAdopt(adoptRule);
                  onOpenChange(false);
                }
              }}
            >
              {t("providers.ruleTest.useRule")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
