import { inputMetaFromModalities } from "./defaults";
import type { ModelFamilyEntry } from "./types";

const TEXT_ONLY = inputMetaFromModalities(["text"]);
const MULTIMODAL = inputMetaFromModalities(["text", "image"]);

/**
 * Xiaomi MiMo (api.xiaomimimo.com).
 * The V2.6 family accepts images, unlike the older V2.5 Pro.
 */
export const MIMO_MODEL_FAMILIES: readonly ModelFamilyEntry[] = [
  {
    id: "mimo-v2.6",
    vendor: "generic",
    match: "mimo-v2.6-*",
    meta: {
      ...MULTIMODAL,
      reasoning: { enabled: true, supportsThinking: true, supportsReasoningEffort: true },
    },
  },
  {
    id: "mimo-v2.5-pro",
    vendor: "generic",
    match: ["mimo-v2.5-pro*", "mimo-v2.5pro*", "mimo-v2-5-pro*"],
    meta: {
      ...TEXT_ONLY,
      reasoning: {
        enabled: true,
        supportsEffort: true,
        supportsThinking: true,
        supportsAdaptiveThinking: false,
        supportsReasoningEffort: true,
      },
    },
  },
  {
    id: "mimo-v2.5",
    vendor: "generic",
    match: ["mimo-v2.5*", "mimo-v2-5*", "mimo*"],
    meta: {
      ...MULTIMODAL,
      reasoning: {
        enabled: true,
        supportsEffort: true,
        supportsThinking: true,
        supportsAdaptiveThinking: false,
        supportsReasoningEffort: true,
      },
    },
  },
];
