// Use the same K/M/B units in all UI languages, including at rounding boundaries.
const compactTokens = new Intl.NumberFormat("en-US", {
  notation: "compact",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function formatTokenCount(count: number): string {
  return count < 1_000 ? count.toLocaleString() : compactTokens.format(count);
}

/** Cache reads are already included in totalInputTokens. */
export function totalTokens(usage: {
  totalInputTokens: number;
  totalOutputTokens: number;
}): number {
  return usage.totalInputTokens + usage.totalOutputTokens;
}
