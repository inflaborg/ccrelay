import { useCallback, useMemo, useState } from "react";
import { probeErrorKey } from "../probeErrorKey";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useEndpointTest, type TestVariantInput, type VariantTestLine } from "./useEndpointTest";

export interface WizardEndpointTestProps {
  /** When false, abort in-flight tests (e.g. dialog closed). */
  wizardOpen?: boolean;
  variants: TestVariantInput[] | null;
  apiKey: string;
  /** When apiKey is missing/masked, server resolves the stored secret. */
  providerId?: string;
  useCustomModels: boolean;
  /** First non-empty model line when custom list is on */
  customFirstModelId: string | null;
  /** Upstream GET /models result when custom list is off */
  probeModels: string[] | null;
  disabled?: boolean;
  /** Shown when a connection test returns 400, so the user can pick a platform rule. */
  onPickRules?: () => void;
  /** Called when a connection test starts, so protocol detection can run with it. */
  onTestStarted?: () => void;
}

function StatusGlyph({ line }: { line: VariantTestLine }) {
  if (line.status === "testing") {
    return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />;
  }
  if (line.status === "pass") {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-500" />;
  }
  return <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />;
}

export const PROTOCOL_LABEL_KEY: Record<VariantTestLine["providerType"], string> = {
  anthropic: "providers.protocol.anthropic",
  openai: "providers.protocol.openai",
  openai_chat: "providers.protocol.openaiChat",
  openai_responses: "providers.protocol.openaiResponses",
};

export function WizardEndpointTest({
  wizardOpen = true,
  variants,
  apiKey,
  providerId,
  useCustomModels,
  customFirstModelId,
  probeModels,
  disabled = false,
  onPickRules,
  onTestStarted,
}: WizardEndpointTestProps) {
  const { t } = useTranslation();
  const { state, runTest, abort } = useEndpointTest();
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  /** Selection inside the multi-model modal (confirmed on Continue). */
  const [modalModelId, setModalModelId] = useState<string>("");

  const probeKey = probeModels?.join("\0") ?? "";

  const [prevProbeKey, setPrevProbeKey] = useState(probeKey);
  if (probeKey !== prevProbeKey) {
    setPrevProbeKey(probeKey);
    setModelPickerOpen(false);
  }

  const variantsKey = useMemo(() => (variants ?? []).map(v => v.id).join("|"), [variants]);

  const [prevVariantsKey, setPrevVariantsKey] = useState(variantsKey);
  if (variantsKey !== prevVariantsKey) {
    setPrevVariantsKey(variantsKey);
    abort();
    setModelPickerOpen(false);
  }

  const [prevWizardOpen, setPrevWizardOpen] = useState(wizardOpen);
  if (wizardOpen !== prevWizardOpen) {
    if (prevWizardOpen && !wizardOpen) {
      abort();
      setModelPickerOpen(false);
    }
    setPrevWizardOpen(wizardOpen);
  }

  const hasAuth = Boolean(apiKey.trim()) || Boolean(providerId?.trim());

  const canClickTest =
    Boolean(variants?.length) &&
    hasAuth &&
    !disabled &&
    state.phase !== "testing" &&
    (useCustomModels
      ? Boolean(customFirstModelId)
      : Boolean(probeModels && probeModels.length >= 1));

  const disabledReason = useMemo(() => {
    if (!variants?.length) {
      return t("wizard.test.incomplete");
    }
    if (!hasAuth) {
      return t("wizard.test.needAuth");
    }
    if (useCustomModels && !customFirstModelId) {
      return t("wizard.test.noModel");
    }
    if (!useCustomModels) {
      if (!probeModels || probeModels.length === 0) {
        return t("wizard.test.noProbeModels");
      }
    }
    return null;
  }, [variants, hasAuth, useCustomModels, customFirstModelId, probeModels, t]);

  const runWithModelId = useCallback(
    (modelId: string) => {
      if (!variants?.length || !modelId.trim()) {
        return;
      }
      onTestStarted?.();
      runTest({
        variants,
        apiKey,
        providerId,
        modelId: modelId.trim(),
      });
    },
    [variants, apiKey, providerId, runTest, onTestStarted]
  );

  const handleTestClick = useCallback(() => {
    if (!variants?.length || !hasAuth) {
      return;
    }
    if (useCustomModels) {
      if (!customFirstModelId) {
        return;
      }
      runWithModelId(customFirstModelId);
      return;
    }
    const pm = probeModels;
    if (!pm || pm.length === 0) {
      return;
    }
    if (pm.length === 1) {
      runWithModelId(pm[0]);
      return;
    }
    const initial = modalModelId && pm.includes(modalModelId) ? modalModelId : (pm[0] ?? "");
    setModalModelId(initial);
    setModelPickerOpen(true);
  }, [
    variants,
    hasAuth,
    useCustomModels,
    customFirstModelId,
    probeModels,
    modalModelId,
    runWithModelId,
  ]);

  const handleModalContinue = useCallback(() => {
    if (!modalModelId.trim()) {
      return;
    }
    setModelPickerOpen(false);
    runWithModelId(modalModelId);
  }, [modalModelId, runWithModelId]);

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0"
            disabled={!canClickTest || Boolean(disabledReason)}
            title={disabledReason ?? undefined}
            onClick={handleTestClick}
          >
            {state.phase === "testing" ? (
              <>
                <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />
                {t("wizard.test.testing")}
              </>
            ) : (
              t("wizard.test.button")
            )}
          </Button>
        </div>

        {state.variants.length > 0 ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            {state.variants.map(line => (
              <span
                key={line.key}
                className="inline-flex max-w-[11rem] items-center gap-1"
                title={line.name}
              >
                <StatusGlyph line={line} />
                <span className="truncate font-medium">
                  {t(
                    line.nativeGemini
                      ? "wizard.brand.geminiVertex"
                      : PROTOCOL_LABEL_KEY[line.providerType]
                  )}
                </span>
              </span>
            ))}
          </div>
        ) : null}
        {state.phase === "done" && state.variants.some(line => line.status === "fail") && (
          <div role="alert" className="basis-full space-y-1 text-xs leading-snug text-destructive">
            {state.variants
              .filter(line => line.status === "fail")
              .map(line => (
                <p key={line.key}>
                  {state.variants.length > 1 &&
                    `${t(line.nativeGemini ? "wizard.brand.geminiVertex" : PROTOCOL_LABEL_KEY[line.providerType])} · `}
                  {t(probeErrorKey(line.detail) ?? "wizard.test.fail", {
                    status: String(line.httpStatus ?? ""),
                  })}
                </p>
              ))}
          </div>
        )}
        {onPickRules &&
        state.variants.some(line => line.status === "fail" && line.httpStatus === 400) ? (
          <button
            type="button"
            className="text-xs text-primary underline-offset-2 hover:underline"
            onClick={onPickRules}
          >
            {t("providers.platformRule.pickForMe")}
          </button>
        ) : null}
      </div>

      <Dialog open={modelPickerOpen} onOpenChange={setModelPickerOpen}>
        <DialogContent className="max-w-md gap-3 p-4 sm:p-5">
          <DialogHeader className="space-y-1.5">
            <DialogTitle className="text-base">{t("wizard.test.pickModelTitle")}</DialogTitle>
            <DialogDescription>{t("wizard.test.pickModelDescription")}</DialogDescription>
          </DialogHeader>
          <div
            className="max-h-[min(50vh,16rem)] space-y-1 overflow-y-auto rounded-md border bg-muted/30 p-1"
            role="listbox"
            aria-label={t("wizard.test.pickModelTitle")}
          >
            {(probeModels ?? []).map(id => (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={modalModelId === id}
                className={cn(
                  "flex w-full rounded-sm px-2 py-1.5 text-left font-mono text-xs transition-colors",
                  modalModelId === id
                    ? "bg-primary/15 text-foreground ring-1 ring-primary/40"
                    : "hover:bg-muted"
                )}
                title={id}
                onClick={() => setModalModelId(id)}
              >
                <span className="min-w-0 truncate">{id}</span>
              </button>
            ))}
          </div>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setModelPickerOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!modalModelId.trim()}
              onClick={handleModalContinue}
            >
              {t("wizard.test.continueWithTest")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
