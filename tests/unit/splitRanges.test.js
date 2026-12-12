import { describe, it, expect } from "vitest";
import {
  cutsToRanges,
  toRangesMode,
  toCutsMode,
  pagesOutsideRanges,
  pagesLeftOut,
  normalizeRange,
  rangePages,
  rangeLabel,
  startBounds,
  endBounds,
  setRangeStart,
  setRangeEnd,
  addRange,
  removeRange,
  formatPageList,
  uniqueNames,
} from "@/lib/splitRanges";

const sorted = (set) => [...set].sort((a, b) => a - b);
const r = (start, end) => ({ start, end });

describe("cutsToRanges", () => {
  it("turns cuts into contiguous ranges", () => {
    expect(cutsToRanges(new Set([4, 2]), 6)).toEqual([r(1, 2), r(3, 4), r(5, 6)]);
    expect(cutsToRanges(new Set(), 3)).toEqual([r(1, 3)]);
    expect(cutsToRanges(new Set(), 0)).toEqual([]);
  });
});

describe("switching modes", () => {
  it("cuts -> ranges: fully binned sections become gaps and leave the bin", () => {
    // Sections 1–2, 3–4 (all binned), 5–6 (page 6 binned)
    const out = toRangesMode(new Set([2, 4]), new Set([3, 4, 6]), 6);
    expect(out.ranges).toEqual([r(1, 2), r(5, 6)]);
    expect(sorted(out.excludedPages)).toEqual([6]);
  });

  it("ranges -> cuts: gaps become their own binned sections", () => {
    const out = toCutsMode([r(1, 2), r(5, 6)], new Set([6]), 8);
    expect(sorted(out.cuts)).toEqual([2, 4, 6]);
    expect(sorted(out.excludedPages)).toEqual([3, 4, 6, 7, 8]);
  });

  it("round-trips ranges with gaps", () => {
    const ranges = [r(2, 3), r(6, 9)];
    const asCuts = toCutsMode(ranges, new Set([7]), 10);
    const back = toRangesMode(asCuts.cuts, asCuts.excludedPages, 10);
    expect(back.ranges).toEqual(ranges);
    expect(sorted(back.excludedPages)).toEqual([7]);
  });

  it("pagesOutsideRanges lists the gaps", () => {
    expect(pagesOutsideRanges([r(2, 3), r(6, 6)], 7)).toEqual([1, 4, 5, 7]);
  });
});

describe("rangeLabel", () => {
  it("letters ranges a–z, then aa, ab…", () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(rangeLabel)).toEqual(["a", "b", "z", "aa", "ab", "az", "ba"]);
  });
});

describe("editing ranges", () => {
  // A 1–3, gap 4–5, B 6–8, gap 9–10
  const ranges = [r(1, 3), r(6, 8)];
  const N = 10;

  it("bounds let a range grow into a gap but not past a neighbour", () => {
    expect(startBounds(ranges, 0)).toEqual({ min: 1, max: 3 });
    expect(endBounds(ranges, 0, N)).toEqual({ min: 1, max: 5 });
    expect(startBounds(ranges, 1)).toEqual({ min: 4, max: 8 });
    expect(endBounds(ranges, 1, N)).toEqual({ min: 6, max: 10 });
  });

  it("setting from/to clamps so ranges never overlap or empty out", () => {
    expect(setRangeEnd(ranges, 0, 99, N)).toEqual([r(1, 5), r(6, 8)]);
    expect(setRangeStart(ranges, 1, 2)).toEqual([r(1, 3), r(4, 8)]);
    expect(setRangeStart(ranges, 0, 9)).toEqual([r(3, 3), r(6, 8)]);
    expect(setRangeEnd(ranges, 1, 10, N)).toEqual([r(1, 3), r(6, 10)]);
    expect(setRangeEnd(ranges, 1, "abc", N)).toEqual(ranges);
  });

  it("add range fills the first gap", () => {
    expect(addRange(ranges, N)).toEqual({ ranges: [r(1, 3), r(4, 5), r(6, 8)], index: 1 });
    expect(addRange([r(3, 5)], 5)).toEqual({ ranges: [r(1, 2), r(3, 5)], index: 0 });
    expect(addRange([r(1, 3)], 6)).toEqual({ ranges: [r(1, 3), r(4, 6)], index: 1 });
  });

  it("with no gaps, add range splits the last page off the selected or last roomy range", () => {
    expect(addRange([r(1, 3), r(4, 6)], 6, 0)).toEqual({ ranges: [r(1, 2), r(3, 3), r(4, 6)], index: 1 });
    expect(addRange([r(1, 3), r(4, 6)], 6)).toEqual({ ranges: [r(1, 3), r(4, 5), r(6, 6)], index: 2 });
    expect(addRange([r(1, 1), r(2, 2)], 2)).toBeNull();
  });

  it("remove range leaves a gap", () => {
    expect(removeRange(ranges, 0)).toEqual([r(6, 8)]);
  });
});

describe("small helpers", () => {
  it("normalizeRange flips upside-down ranges", () => {
    expect(normalizeRange(r(5, 2))).toEqual(r(2, 5));
  });

  it("rangePages splits kept and binned pages", () => {
    expect(rangePages(r(1, 5), new Set([2, 3, 9]))).toEqual({ kept: [1, 4, 5], skipped: [2, 3] });
  });

  it("formatPageList collapses runs", () => {
    expect(formatPageList([3, 4, 5, 8, 10, 11])).toBe("3–5, 8, 10–11");
    expect(formatPageList([2])).toBe("2");
  });

  it("regression: pagesLeftOut counts a page that is binned and outside every range once", () => {
    expect(pagesLeftOut([r(1, 3)], new Set([4]), 5)).toEqual([4, 5]);
    expect(pagesLeftOut([r(2, 3)], new Set([2]), 3)).toEqual([1, 2]);
    expect(pagesLeftOut([r(1, 3)], new Set(), 3)).toEqual([]);
  });

  it("uniqueNames suffixes repeats", () => {
    expect(uniqueNames(["a.pdf", "b.pdf", "a.pdf", "a.pdf"])).toEqual(["a.pdf", "b.pdf", "a (2).pdf", "a (3).pdf"]);
  });
});
