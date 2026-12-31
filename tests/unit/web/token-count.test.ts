import { describe, expect, it } from "vitest";
import { formatTokenCount } from "../../../web/src/lib/tokenCount";

describe("compact token counts", () => {
  it.each([
    [0, "0"],
    [519, "519"],
    [999, "999"],
    [1_000, "1.0K"],
    [1_146, "1.1K"],
    [244_613, "244.6K"],
    [999_949, "999.9K"],
    [999_950, "1.0M"],
    [1_050_000, "1.1M"],
    [1_000_000_000, "1.0B"],
  ] as const)("formats %i as %s", (value, expected) => {
    expect(formatTokenCount(value)).toBe(expected);
  });
});
