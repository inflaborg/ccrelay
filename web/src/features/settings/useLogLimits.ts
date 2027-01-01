import { useState } from "react";
import type { LoggingSettings } from "@/types/api";
export const fields = ["maxAgeDays", "metricsMaxAgeDays", "maxRows", "maxSizeMB"] as const;
type Limits = NonNullable<LoggingSettings["retention"]>;
export function useLogLimits(data: LoggingSettings) {
  const saved = data.retention;
  const [values, setValues] = useState(() => ({
    maxAgeDays: String(saved?.maxAgeDays ?? 30),
    metricsMaxAgeDays: String(saved?.metricsMaxAgeDays ?? saved?.maxAgeDays ?? 30),
    maxRows: String(saved?.maxRows ?? 10000),
    maxSizeMB: String(saved?.maxSizeMB ?? 256),
  }));
  const [dirty, setDirty] = useState(false);
  const valid = fields.every(
    key =>
      values[key].trim() !== "" &&
      Number.isFinite(Number(values[key])) &&
      Number(values[key]) >= 0 &&
      (key !== "maxRows" || Number.isSafeInteger(Number(values[key])))
  );
  const retention: Limits = {
    maxAgeDays: Number(values.maxAgeDays),
    metricsMaxAgeDays: Number(values.metricsMaxAgeDays),
    maxRows: Number(values.maxRows),
    maxSizeMB: Number(values.maxSizeMB),
  };
  return {
    values,
    retention,
    valid,
    dirty,
    change(key: (typeof fields)[number], value: string) {
      setDirty(true);
      setValues(v => ({ ...v, [key]: value }));
    },
    saved: () => setDirty(false),
  };
}
