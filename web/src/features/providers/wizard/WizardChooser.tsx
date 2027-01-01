import { useTranslation } from "react-i18next";
import { Settings2 } from "lucide-react";
import openai from "@/assets/partners/openai.svg?inline";
import anthropic from "@/assets/partners/anthropic.svg?inline";
import azure from "@/assets/partners/azure-color.svg?inline";
import grok from "@/assets/partners/grok.svg?inline";
import gemini from "@/assets/partners/gemini-color.svg?inline";
import vertex from "@/assets/partners/vertexai-color.svg?inline";
import zai from "@/assets/partners/zai.svg?inline";
import xiaomi from "@/assets/partners/xiaomi.png?inline";
import deepseek from "@/assets/partners/deepseek-color.svg?inline";
import minimax from "@/assets/partners/minimax-color.svg?inline";
import longcat from "@/assets/partners/longcat-color.svg?inline";
import astraflow from "@/assets/partners/astraflow.png?inline";
import type { PARTNER_PRESET_DISPLAY_ORDER } from "../providerSortOrder";
import { cn } from "@/lib/utils";
import type { PartnerPreset } from "./types";
import { GENERIC_ENDPOINT_PRESETS, PARTNER_PRESETS } from "./presets";

export interface WizardChooserProps {
  onSelectCustom: () => void;
  onSelectPreset: (preset: PartnerPreset) => void;
}

// Bundle images with the UI so they work offline and inside the VS Code webview.
const presetLogos: Record<string, string> = {
  "generic-openai-chat": openai,
  "generic-anthropic": anthropic,
  "azure-openai": azure,
  xai: grok,
  "gemini-openai": gemini,
  "gemini-vertex": vertex,
  glm: zai,
  xiaomi,
  deepseek,
  minimax,
  longcat,
  astraflow,
} satisfies Record<
  (typeof PARTNER_PRESET_DISPLAY_ORDER)[number] | "generic-openai-chat" | "generic-anthropic",
  string
>;

function PresetCardIcon({ presetId }: { presetId: string }) {
  const logo = presetLogos[presetId];
  return (
    <img
      src={logo}
      alt=""
      draggable={false}
      className={cn(
        "size-5 shrink-0 object-contain",
        [openai, anthropic, grok, zai].includes(logo) && "invert"
      )}
    />
  );
}

export function WizardChooser({ onSelectCustom, onSelectPreset }: WizardChooserProps) {
  const { t } = useTranslation();

  function presetCards(presets: readonly PartnerPreset[]) {
    return (
      <div className="grid gap-2 sm:grid-cols-2">
        {presets.map(preset => (
          <button
            key={preset.id}
            type="button"
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-lg border bg-card px-3 py-2 text-left text-sm font-medium transition-colors",
              "hover:border-muted-foreground/60 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            )}
            onClick={() => onSelectPreset(preset)}
          >
            <PresetCardIcon presetId={preset.id} />
            {t(preset.nameKey)}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">
          {t("wizard.chooser.genericSection")}
        </p>
        {presetCards(GENERIC_ENDPOINT_PRESETS)}
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">
          {t("wizard.chooser.customSection")}
        </p>
        <button
          type="button"
          className={cn(
            "flex w-full items-start gap-3 rounded-lg border bg-card p-3 text-left transition-colors",
            "hover:bg-accent/50 focus:outline-none focus:ring-2 focus:ring-ring"
          )}
          onClick={onSelectCustom}
        >
          <Settings2 className="h-5 w-5 shrink-0 text-muted-foreground mt-0.5" />
          <div>
            <div className="text-sm font-medium">{t("wizard.chooser.custom")}</div>
            <div className="text-xs text-muted-foreground mt-1">
              {t("wizard.chooser.customDesc")}
            </div>
          </div>
        </button>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">{t("wizard.chooser.partners")}</p>
        {presetCards(PARTNER_PRESETS)}
      </div>
    </div>
  );
}
