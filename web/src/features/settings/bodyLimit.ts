const MIB = 1024 ** 2;

export function bodyLimitMiB(bytes: number): string {
  return String(bytes / MIB);
}

/** Unlimited is an explicit choice, never inferred from blank or rounded-down input. */
export function bodyLimitBytes(mib: string): number | undefined {
  const bytes = Math.round(Number(mib) * MIB);
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : undefined;
}
