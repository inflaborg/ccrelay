import { describe, expect, it } from "vitest";
import { pageLinks } from "../../../web/src/features/logs/pageLinks";

describe("log page links", () => {
  it("shows every page in short results", () => {
    expect(pageLinks(1, 1)).toEqual([1]);
    expect(pageLinks(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("keeps the first, last and adjacent pages accessible without growing the bar", () => {
    expect(pageLinks(1, 100)).toEqual([1, 2, 3, 4, 5, "…", 100]);
    expect(pageLinks(40, 100)).toEqual([1, "…", 39, 40, 41, "…", 100]);
    expect(pageLinks(100, 100)).toEqual([1, "…", 96, 97, 98, 99, 100]);
  });
});
