import { inputMetaFromModalities, REASONING_CAPABLE } from "./defaults";
import type { ModelFamilyEntry } from "./types";

export const MINIMAX_MODEL_FAMILIES: readonly ModelFamilyEntry[] = [
  {
    id: "minimax-adaptive",
    vendor: "generic",
    match: ["minimax-m4", "minimax-m4-highspeed", "minimax-m3.1-flash"],
    meta: {
      ...inputMetaFromModalities(["text", "image"]),
      reasoning: { ...REASONING_CAPABLE },
      openaiChat: { validReasoningEfforts: ["low", "medium", "high", "xhigh", "max"] },
    },
  },
];
