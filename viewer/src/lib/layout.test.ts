import { describe, expect, it } from "vitest";
import type { WarehouseMeta } from "../data";
import { binRange, hottestPerFace, label, slotAt, slotCount, xDispatch } from "./layout";

const w: WarehouseMeta = {
  aisles: 20,
  bays: 30,
  levels: 4,
  sides: 2,
  aisle_pitch: 4,
  bay_width: 1.2,
  cross_aisle: 2,
  depot_offset: 3,
  dispatch: "centre",
};

describe("slot geometry matches the Python engine", () => {
  it("counts 4,800 slots and decodes slot numbers", () => {
    expect(slotCount(w)).toBe(4800);
    expect(slotAt(w, 240).aisle).toBe(1);
    expect(slotAt(w, 8).bay).toBe(1);
    expect(slotAt(w, 4).side).toBe(1);
    expect(slotAt(w, 5).level).toBe(1);
    expect(slotAt(w, 0).y).toBeCloseTo(0.6);
  });
  it("labels slots like the engine", () => {
    expect(label(w, 0)).toBe("A01-B01-L1");
    expect(label(w, 7 * 240 + 11 * 8 + 4 + 1)).toBe("A08-B12-R2");
  });
  it("places dispatch", () => {
    expect(xDispatch(w)).toBe(38);
    expect(xDispatch({ ...w, dispatch: "left" })).toBe(0);
  });
});

describe("trail bins", () => {
  it("describe each bin with the published edges", () => {
    const edges = [2, 10, 37, 98, 200];
    expect(binRange("0", edges)).toBe("trail below 2");
    expect(binRange("3", edges)).toBe("trail 37\u201398");
    expect(binRange("5", edges)).toBe("trail 200+");
    expect(binRange("-", edges)).toBe("empty slot");
  });
  it("keep the hottest level per rack face", () => {
    const small = { ...w, aisles: 1, bays: 1, levels: 2, sides: 2 };
    const cells = hottestPerFace(small, "13-2");
    expect(cells.map((c) => c.bin)).toEqual(["3", "2"]);
  });
});
