import { describe, it, expect } from "vitest";
import { takeInsert, placeInsert, moveInsert } from "@/lib/spliceMove";

const a = { id: "a" };
const b = { id: "b" };
const c = { id: "c" };
const ids = (map) => Object.fromEntries(Object.entries(map).map(([k, list]) => [k, list.map((i) => i.id)]));

describe("spliceMove", () => {
  it("takeInsert removes the item, drops an emptied gap, and says where it was", () => {
    const out = takeInsert({ 0: [a], 2: [b, c] }, "c");
    expect(ids(out.inserts)).toEqual({ 0: ["a"], 2: ["b"] });
    expect([out.item, out.gapIndex, out.index]).toEqual([c, 2, 1]);
    expect(ids(takeInsert({ 0: [a] }, "a").inserts)).toEqual({});
    expect(takeInsert({ 0: [a] }, "zzz")).toBeNull();
  });

  it("placeInsert inserts at a clamped position, creating the gap if needed", () => {
    expect(ids(placeInsert({ 1: [a, b] }, c, 1, 1))).toEqual({ 1: ["a", "c", "b"] });
    expect(ids(placeInsert({ 1: [a] }, c, 1, 99))).toEqual({ 1: ["a", "c"] });
    expect(ids(placeInsert({}, c, 4, 0))).toEqual({ 4: ["c"] });
  });

  it("moveInsert moves within a gap and across gaps without mutating the input", () => {
    const start = { 0: [a, b], 3: [c] };
    expect(ids(moveInsert(start, "a", 0, 1))).toEqual({ 0: ["b", "a"], 3: ["c"] });
    expect(ids(moveInsert(start, "a", 3, 0))).toEqual({ 0: ["b"], 3: ["a", "c"] });
    expect(ids(moveInsert(start, "c", 5, 0))).toEqual({ 0: ["a", "b"], 5: ["c"] });
    expect(ids(start)).toEqual({ 0: ["a", "b"], 3: ["c"] });
  });
});
