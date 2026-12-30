import { useTranslation } from "react-i18next";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { autoDetectLabelId, platformRuleOptions, type ProviderProtocol } from "./platformRuleUi";
import type { PlatformRuleSetting } from "@ccrelay/shared/platformRules";

export interface PlatformRuleFieldProps {
  providerType: ProviderProtocol;
  baseUrl: string;
  openaiCompat?: string;
  value: PlatformRuleSetting;
  onChange: (value: PlatformRuleSetting) => void;
  onPickForMe: () => void;
  pickDisabledReason?: string;
}

export function PlatformRuleField({
  providerType,
  baseUrl,
  openaiCompat,
  value,
  onChange,
  onPickForMe,
  pickDisabledReason,
}: PlatformRuleFieldProps) {
  const { t } = useTranslation();
  const detected = autoDetectLabelId(baseUrl, openaiCompat);
  const unmatched = value === "auto" && !detected;
  const effectiveRule = value === "auto" ? detected : value === "none" ? undefined : value;
  const chatOnlySearchHint =
    providerType === "openai_chat" && (effectiveRule === "xai" || effectiveRule === "azure-openai");

  return (
    <div className="space-y-1">
      <Label className="text-xs font-medium">{t("providers.platformRule.label")}</Label>
      <div className="flex items-center gap-2">
        <SelectField
          value={value}
          options={platformRuleOptions(providerType).map(id => ({
            value: id,
            label: t(`providers.platformRule.ids.${id}`),
          }))}
          onChange={v => onChange(v as PlatformRuleSetting)}
          className="h-8 min-w-0 flex-1 text-xs"
        />
        <Button
          type="button"
          size="sm"
          variant={unmatched ? "default" : "outline"}
          className="h-8 shrink-0 text-xs"
          disabled={Boolean(pickDisabledReason)}
          title={pickDisabledReason}
          onClick={onPickForMe}
        >
          {t("providers.platformRule.pickForMe")}
        </Button>
      </div>
      {value === "auto" ? (
        <p className="text-[10px] text-muted-foreground">
          {detected
            ? t("providers.platformRule.detected", {
                name: t(`providers.platformRule.ids.${detected}`),
              })
            : t("providers.platformRule.unmatched")}
        </p>
      ) : (
        <p className="text-[10px] text-muted-foreground">
          {t("providers.platformRule.manualHelp")}
        </p>
      )}
      {providerType === "openai" ? (
        <p className="text-[10px] text-muted-foreground">
          {t("providers.platformRule.openaiPassthrough")}
        </p>
      ) : null}
      {chatOnlySearchHint ? (
        <p className="text-[10px] text-muted-foreground">
          {t("providers.platformRule.chatOnlySearch")}
        </p>
      ) : null}
    </div>
  );
}
