import { describe, expect, it } from "vitest";
import { fromFile, fromRectangle, plan, TEMPLATES } from "./floorplan";
import {
  DEFAULT_RULE,
  duplicates,
  generateLabels,
  LOCATION_HEADER,
  letters,
  locationRows,
  parseLocationCsv,
  planFile,
  toCsv,
} from "./naming";

const rectangle = fromRectangle({
  aisles: 3,
  bays: 4,
  levels: 2,
  sides: 2,
  aisle_pitch: 4,
  bay_width: 1.2,
  dispatch: "centre",
});

describe("location names", () => {
  it("names facing racks as one aisle with sides, bay 1 nearest dispatch", () => {
    const labels = generateLabels(rectangle);
    expect(labels).toHaveLength(3 * 2 * 4 * 2);
    expect(labels.slice(0, 4)).toEqual(["A01-B04-L1", "A01-B04-L2", "A01-B04-R1", "A01-B04-R2"]);
    expect(labels).toContain("A03-B01-R2");
    expect(duplicates(labels)).toEqual([]);
  });

  it("follows the chosen rule", () => {
    const labels = generateLabels({
      ...rectangle,
      naming: {
        ...DEFAULT_RULE,
        pattern: "{aisle}{bay}{level}",
        pairFaces: false,
        aisleFrom: "end",
        bayFrom: "start",
        aisleStyle: "letter",
        levelStyle: "letter",
        bayDigits: 3,
      },
    });
    expect(labels[0]).toBe("F001A");
    expect(labels[1]).toBe("F001B");
    expect(duplicates(labels)).toEqual([]);
  });

  it("reports duplicate codes", () => {
    const labels = generateLabels({
      ...rectangle,
      naming: { ...DEFAULT_RULE, pattern: "A{aisle}" },
    });
    expect(duplicates(labels)).toContain("A01");
  });

  it("gives every template unique codes by default", () => {
    for (const t of TEMPLATES.filter((t) => t.id !== "blank"))
      expect(duplicates(generateLabels(t.make())), t.id).toEqual([]);
  });

  it("counts letters like spreadsheet columns", () => {
    expect([letters(1), letters(26), letters(27), letters(52), letters(53)]).toEqual([
      "A",
      "Z",
      "AA",
      "AZ",
      "BA",
    ]);
  });

  it("imports site codes from a CSV and uses them", () => {
    const csv = 'Row;Column;Level;Location code\n2;1;1;"GZ-01,1"\n2;1;2;GZ-01-2\n';
    const found = parseLocationCsv(csv, rectangle);
    expect(found.problems).toEqual([]);
    expect(found.applied).toBe(2);
    const labels = generateLabels({ ...rectangle, codes: found.codes });
    expect(labels[0]).toBe("GZ-01,1");
    expect(labels[1]).toBe("GZ-01-2");
  });

  it("explains bad CSV lines", () => {
    const found = parseLocationCsv(
      "row,column,level,location\n1,1,1,X\n2,1,9,Y\n2,1,1,\nx,1,1,Z\n",
      rectangle,
    );
    expect(found.applied).toBe(0);
    expect(found.problems).toHaveLength(4);
    expect(found.problems[0]).toMatch(/not a rack/);
  });

  it("round-trips the location list and plan files", () => {
    const rows = [LOCATION_HEADER, ...locationRows(rectangle)];
    const back = parseLocationCsv(toCsv(rows), rectangle);
    expect(back.applied).toBe(generateLabels(rectangle).length);
    const named = { ...rectangle, codes: back.codes };
    const reread = fromFile(planFile(named));
    expect(generateLabels(reread)).toEqual(generateLabels(named));
    const fromLabels = fromFile(
      JSON.stringify({ ...plan(rectangle.rows, "x", 1.2, 2), labels: generateLabels(named) }),
    );
    expect(generateLabels(fromLabels)).toEqual(generateLabels(named));
  });
});
