/**
 * Wire ids that must resolve to the gpt-6 family.
 * Include current names, dotted minors, later majors, and a provider prefix so a
 * new series member cannot skip Chat / Responses / catalog rules unnoticed.
 */
export const GPT6_SERIES_MODEL_IDS: readonly string[] = [
  "gpt-6",
  "gpt-6-astra",
  "gpt-6-luna-1",
  "gpt-6.1",
  "gpt-6.1-mini",
  "GPT-6.1-MINI",
  "gpt-6.2",
  "gpt-6.2-sol",
  "gpt-6.3",
  "gpt-6.3-astra",
  "gpt-6.3-luna",
  "gpt-6.4-preview",
  "gpt-6.10",
  "gpt-7",
  "gpt-7-mini",
  "gpt-10",
  "llm-router-dev:gpt-6.3-astra",
  "llm-router-dev:gpt-6.4-sol",
];

/** Nearby ids that must stay outside the gpt-6 family. */
export const GPT6_SERIES_NEGATIVE_IDS: readonly { id: string; family: string }[] = [
  { id: "gpt-5.6-sol", family: "gpt-5.6" },
  { id: "gpt-5.4", family: "gpt-5" },
  { id: "gpt-4.1", family: "gpt-4" },
];
