import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { probeErrorKey } from "./probeErrorKey";
import { Button } from "@/components/ui/button";
import { api } from "@/api/client";
import type {
  ProtocolDetectResponse,
  WizardEndpointVariantInput,
  WizardProviderType,
} from "@/types/api";

export interface ProtocolDetectFieldProps {
  providerType: WizardProviderType;
  baseUrl: string;
  apiKey: string;
  providerId?: string;
  modelId: string | null;
  /** Same snapshot the connection test uses, so mapping and platform rules apply. */
  variant?: WizardEndpointVariantInput | null;
  disabled?: boolean;
  /** Incremented by the connection test so detection runs with that click. */
  detectNonce?: number;
  onSwitch: (next: WizardProviderType) => void;
}

function fingerprint(input: ProtocolDetectFieldProps): string {
  return [
    input.baseUrl,
    input.apiKey,
    input.providerId ?? "",
    input.modelId ?? "",
    input.providerType,
    JSON.stringify(input.variant ?? null),
  ].join("\0");
}

export function ProtocolDetectField(props: ProtocolDetectFieldProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ProtocolDetectResponse | null>(null);
  const [resultKey, setResultKey] = useState("");
  const currentKey = fingerprint(props);
  const stale = Boolean(result) && resultKey !== currentKey;
  const openaiType =
    props.providerType === "openai" ||
    props.providerType === "openai_chat" ||
    props.providerType === "openai_responses";

  const canDetect =
    openaiType &&
    Boolean(props.baseUrl.trim()) &&
    Boolean(props.modelId) &&
    (Boolean(props.apiKey.trim()) || Boolean(props.providerId)) &&
    !props.disabled &&
    !busy;

  const run = async (): Promise<void> => {
    if (!canDetect || !props.modelId) {
      return;
    }
    setBusy(true);
    try {
      const next = await api.wizardProtocolDetect({
        apiKey: props.apiKey.trim() || undefined,
        providerId: props.providerId,
        modelId: props.modelId,
        variant: {
          ...(props.variant ?? {}),
          id: props.variant?.id || props.providerId || "detect",
          name: props.variant?.name || props.providerId || "detect",
          baseUrl: props.baseUrl.trim(),
          providerType: props.providerType,
        },
      });
      setResult(next);
      setResultKey(currentKey);
    } catch {
      setResult({
        ok: true,
        modelId: props.modelId,
        chat: { status: "inconclusive", reason: "network" },
        responses: { status: "inconclusive", reason: "network" },
      });
      setResultKey(currentKey);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (props.detectNonce && props.detectNonce > 0) {
      void run();
    }
    // Run only when the parent asks, not on every field change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.detectNonce]);

  const hint = useMemo(() => {
    if (!result) {
      return null;
    }
    if (stale) {
      return {
        text: t("providers.protocolDetect.stale"),
        suggest: undefined as WizardProviderType | undefined,
      };
    }
    const chat = result.chat.status;
    const responses = result.responses.status;
    if (chat === "inconclusive" || responses === "inconclusive") {
      const active = props.providerType === "openai_responses" ? result.responses : result.chat;
      const key =
        active.status === "inconclusive" && active.httpStatus
          ? probeErrorKey(active.reason)
          : undefined;
      if (key) return { text: t(key, { status: String(active.httpStatus) }), suggest: undefined };
      return {
        text: t("providers.protocolDetect.inconclusive", { model: result.modelId }),
        suggest: undefined,
      };
    }
    if (chat === "supported" && responses === "supported") {
      if (props.providerType === "openai") {
        return {
          text: t("providers.protocolDetect.pass", { model: result.modelId }),
          suggest: undefined,
        };
      }
      return {
        text: t("providers.protocolDetect.both", { model: result.modelId }),
        suggest: "openai" as const,
      };
    }
    if (chat === "supported" && responses === "unsupported") {
      if (props.providerType === "openai_chat") {
        return {
          text: t("providers.protocolDetect.pass", { model: result.modelId }),
          suggest: undefined,
        };
      }
      return {
        text: t("providers.protocolDetect.chatOnly", { model: result.modelId }),
        suggest: "openai_chat" as const,
      };
    }
    if (chat === "unsupported" && responses === "supported") {
      if (props.providerType === "openai_responses") {
        return {
          text: t("providers.protocolDetect.pass", { model: result.modelId }),
          suggest: undefined,
        };
      }
      return {
        text: t("providers.protocolDetect.responsesOnly", { model: result.modelId }),
        suggest: "openai_responses" as const,
      };
    }
    return {
      text: t("providers.protocolDetect.neither", { model: result.modelId }),
      suggest: undefined,
    };
  }, [props.providerType, result, stale, t]);

  if (!openaiType) {
    return null;
  }

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 text-xs"
        disabled={!canDetect}
        onClick={() => void run()}
      >
        {busy ? t("providers.protocolDetect.running") : t("providers.protocolDetect.button")}
      </Button>
      {hint ? (
        <p className="text-[10px] text-muted-foreground">
          {hint.text}{" "}
          {hint.suggest ? (
            <button
              type="button"
              className="underline"
              onClick={() => props.onSwitch(hint.suggest!)}
            >
              {t("providers.protocolDetect.switch")}
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
