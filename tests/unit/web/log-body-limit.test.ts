import { describe, expect, it } from "vitest";
import { bodyLimitBytes, bodyLimitMiB } from "../../../web/src/features/settings/bodyLimit";

describe("log body size settings", () => {
  it.each([
    ["0.5", 524288],
    ["1", 1048576],
    ["2.25", 2359296],
    ["4", 4194304],
  ] as const)("converts %s MiB to whole bytes", (mib, bytes) => {
    expect(bodyLimitBytes(mib)).toBe(bytes);
  });

  it.each(["", "0", "-2", "0.0000001", "1e50", "invalid"])(
    "rejects %j instead of enabling unlimited logging",
    size => {
      expect(bodyLimitBytes(size)).toBeUndefined();
    }
  );

  it("preserves an existing byte limit even when it is not a round number of MiB", () => {
    for (const bytes of [1, 32567, 1000000, 1048577]) {
      expect(bodyLimitBytes(bodyLimitMiB(bytes))).toBe(bytes);
    }
  });
});
