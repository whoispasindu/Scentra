import { describe, expect, it } from "vitest";
import {
  analyse,
  fromFile,
  fromRectangle,
  lineCells,
  plan,
  rectCells,
  resize,
  setCells,
  TEMPLATES,
  toFile,
} from "./floorplan";

const corridor = plan(["#.#", "#.#", "#.#", ".D."], "corridor", 1, 2);

describe("floor plans", () => {
  it("counts racks, slots and reach like the engine", () => {
    const a = analyse(corridor);
    expect(a.racks).toBe(6);
    expect(a.slots).toBe(12);
    expect(Array.from(a.rackReach)).toEqual([3, 3, 2, 2, 1, 1]);
    expect(a.farthestMetres).toBe(3);
    expect(a.problems).toEqual([]);
  });

  it("flags racks with no aisle and areas cut off", () => {
    expect(analyse(plan(["XXX..", "X#X..", "XXX.D"], "walled")).unreachable).toHaveLength(1);
    const split = analyse(plan(["#.X.#", "#.X.#", ".DX.D"], "split"));
    expect(split.cutOff).toBe(true);
    expect(split.problems.join(" ")).toMatch(/cut off/);
    expect(analyse(plan(["...", "..."], "empty")).problems).toHaveLength(2);
  });

  it("ships templates that are ready to run on the sample", () => {
    for (const t of TEMPLATES.filter((t) => t.id !== "blank")) {
      const a = analyse(t.make());
      expect(a.problems, t.id).toEqual([]);
      expect(a.slots, t.id).toBeGreaterThan(4000);
    }
  });

  it("turns the rectangle settings into the same number of slots", () => {
    const p = fromRectangle({
      aisles: 20,
      bays: 30,
      levels: 4,
      sides: 2,
      aisle_pitch: 4,
      bay_width: 1.2,
      dispatch: "centre",
    });
    const a = analyse(p);
    expect(a.slots).toBe(4800);
    expect(a.problems).toEqual([]);
    expect(p.rows[p.rows.length - 1].indexOf("D")).toBe(28);
  });

  it("edits cells, lines, rectangles and size", () => {
    const rows = setCells(["....", "...."], rectCells(0, 1, 1, 2), "#");
    expect(rows).toEqual([".##.", ".##."]);
    expect(lineCells(0, 0, 0, 3)).toHaveLength(4);
    expect(resize(rows, 6, 3)).toEqual([".##...", ".##...", "......"]);
  });

  it("round-trips files and reads plain text grids", () => {
    const again = fromFile(toFile(corridor));
    expect(again).toEqual(corridor);
    const text = fromFile("#.#\n#.#\n.D.\n", "typed");
    expect(text.rows).toEqual(["#.#", "#.#", ".D."]);
    expect(() => fromFile('{"rows":["#Q"]}')).toThrow(/unknown cell codes/);
  });
});
