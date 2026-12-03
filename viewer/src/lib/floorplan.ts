import type { NamingRule } from "./naming";

export type CellCode = "." | "#" | "X" | "D";

export interface FloorPlanSpec {
  kind: "floor-plan";
  version: 1;
  name: string;
  cell_size: number;
  levels: number;
  rows: string[];
  naming?: NamingRule;
  codes?: Record<string, string>;
  labels?: string[];
}

export interface RectangleSpec {
  aisles: number;
  bays: number;
  levels: number;
  sides: number;
  aisle_pitch: number;
  bay_width: number;
  dispatch: "left" | "centre" | "right";
}

export interface PlanAnalysis {
  racks: number;
  slots: number;
  docks: number;
  accessCells: number;
  walkSteps: Int32Array;
  rackReach: Int32Array;
  unreachable: number[];
  cutOff: boolean;
  farthestMetres: number;
  problems: string[];
}

export const MAX_SIDE = 160;
export const MAX_LEVELS = 10;
export const MAX_ACCESS_CELLS = 4000;
export const CODES: CellCode[] = [".", "#", "X", "D"];
const STEPS: [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

export function plan(rows: string[], name: string, cellSize = 1.2, levels = 4): FloorPlanSpec {
  return { kind: "floor-plan", version: 1, name, cell_size: cellSize, levels, rows };
}

export function setCells(rows: string[], cells: [number, number][], code: CellCode): string[] {
  if (!cells.length) return rows;
  const byRow = new Map<number, number[]>();
  for (const [r, c] of cells) {
    if (r < 0 || r >= rows.length || c < 0 || c >= rows[0].length) continue;
    byRow.set(r, [...(byRow.get(r) ?? []), c]);
  }
  if (!byRow.size) return rows;
  return rows.map((row, r) => {
    const cols = byRow.get(r);
    if (!cols) return row;
    const chars = row.split("");
    for (const c of cols) chars[c] = code;
    return chars.join("");
  });
}

export function rectCells(r0: number, c0: number, r1: number, c1: number): [number, number][] {
  const cells: [number, number][] = [];
  for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r++)
    for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c++) cells.push([r, c]);
  return cells;
}

export function lineCells(r0: number, c0: number, r1: number, c1: number): [number, number][] {
  const cells: [number, number][] = [];
  const n = Math.max(Math.abs(r1 - r0), Math.abs(c1 - c0), 1);
  for (let i = 0; i <= n; i++)
    cells.push([Math.round(r0 + ((r1 - r0) * i) / n), Math.round(c0 + ((c1 - c0) * i) / n)]);
  return cells;
}

export function resize(rows: string[], width: number, height: number): string[] {
  const w = Math.max(3, Math.min(MAX_SIDE, Math.round(width)));
  const h = Math.max(3, Math.min(MAX_SIDE, Math.round(height)));
  return Array.from({ length: h }, (_, r) => (rows[r] ?? "").slice(0, w).padEnd(w, "."));
}

export function analyse(p: FloorPlanSpec): PlanAnalysis {
  const rows = p.rows;
  const h = rows.length;
  const w = h ? rows[0].length : 0;
  const at = (r: number, c: number) => rows[r][c];
  const walkable = (r: number, c: number) =>
    r >= 0 && r < h && c >= 0 && c < w && (at(r, c) === "." || at(r, c) === "D");
  const walkSteps = new Int32Array(h * w).fill(-1);
  const queue = new Int32Array(h * w);
  let head = 0;
  let tail = 0;
  let docks = 0;
  const racks: number[] = [];
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      if (at(r, c) === "D") {
        walkSteps[r * w + c] = 0;
        queue[tail++] = r * w + c;
        docks++;
      } else if (at(r, c) === "#") racks.push(r * w + c);
    }
  while (head < tail) {
    const cell = queue[head++];
    const r = Math.floor(cell / w);
    const c = cell % w;
    for (const [dr, dc] of STEPS) {
      const nr = r + dr;
      const nc = c + dc;
      if (walkable(nr, nc) && walkSteps[nr * w + nc] < 0) {
        walkSteps[nr * w + nc] = walkSteps[cell] + 1;
        queue[tail++] = nr * w + nc;
      }
    }
  }
  const rackReach = new Int32Array(racks.length).fill(-1);
  const access = new Set<number>();
  const unreachable: number[] = [];
  racks.forEach((cell, i) => {
    const r = Math.floor(cell / w);
    const c = cell % w;
    let best = -1;
    let bestSteps = Infinity;
    for (const [dr, dc] of STEPS) {
      const nr = r + dr;
      const nc = c + dc;
      if (!walkable(nr, nc)) continue;
      const s = walkSteps[nr * w + nc];
      if (s >= 0 && s < bestSteps) {
        best = nr * w + nc;
        bestSteps = s;
      }
    }
    if (best < 0) unreachable.push(cell);
    else {
      rackReach[i] = bestSteps;
      access.add(best);
    }
  });
  let cutOff = false;
  if (access.size > 1) {
    const seen = new Uint8Array(h * w);
    const start = access.values().next().value as number;
    seen[start] = 1;
    head = 0;
    tail = 0;
    queue[tail++] = start;
    while (head < tail) {
      const cell = queue[head++];
      const r = Math.floor(cell / w);
      const c = cell % w;
      for (const [dr, dc] of STEPS) {
        const nr = r + dr;
        const nc = c + dc;
        if (walkable(nr, nc) && !seen[nr * w + nc]) {
          seen[nr * w + nc] = 1;
          queue[tail++] = nr * w + nc;
        }
      }
    }
    for (const cell of access) if (!seen[cell]) cutOff = true;
  }
  const reach = Array.from(rackReach).filter((s) => s >= 0);
  const problems: string[] = [];
  if (!racks.length) problems.push("Draw at least one rack.");
  if (!docks) problems.push("Mark at least one dispatch point.");
  if (docks && unreachable.length)
    problems.push(
      `${unreachable.length} rack${unreachable.length === 1 ? "" : "s"} cannot be reached: leave an aisle beside every rack.`,
    );
  if (cutOff) problems.push("Some aisles are cut off from the rest: connect every aisle.");
  if (access.size > MAX_ACCESS_CELLS)
    problems.push(
      `Too detailed: ${access.size.toLocaleString()} aisle cells beside racks (limit ${MAX_ACCESS_CELLS.toLocaleString()}). Use bigger cells.`,
    );
  return {
    racks: racks.length,
    slots: racks.length * p.levels,
    docks,
    accessCells: access.size,
    walkSteps,
    rackReach,
    unreachable,
    cutOff,
    farthestMetres: reach.length ? Math.max(...reach) * p.cell_size : 0,
    problems,
  };
}

function aisleBlock(width: number, height: number, docks: number[]): string[][] {
  const grid = Array.from({ length: height }, () => Array.from({ length: width }, () => "."));
  for (let r = 1; r < height - 2; r++)
    for (let c = 0; c < width; c++) if (c % 3 !== 0) grid[r][c] = "#";
  grid[height - 1] = Array.from({ length: width }, () => "X");
  for (const c of docks) grid[height - 1][c] = "D";
  return grid;
}

function cut(grid: string[][], r0: number, r1: number, c0: number, c1: number) {
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) grid[r][c] = "X";
  for (let c = c0; c <= c1; c++) grid[r1 + 1][c] = ".";
}

const join = (grid: string[][]) => grid.map((row) => row.join(""));

export function fromRectangle(w: RectangleSpec): FloorPlanSpec {
  const perAisle = w.sides === 2 ? "#.#" : ".#";
  const width = Math.min(MAX_SIDE, perAisle.length * w.aisles);
  const height = Math.min(MAX_SIDE, w.bays + 3);
  const line = perAisle.repeat(w.aisles).slice(0, width);
  const rows = [
    ".".repeat(width),
    ...Array.from({ length: height - 3 }, () => line),
    ".".repeat(width),
  ];
  const walkway = (aisle: number) => (w.sides === 2 ? 3 * aisle + 1 : 2 * aisle);
  const aisle = { left: 0, centre: Math.floor((w.aisles - 1) / 2), right: w.aisles - 1 }[
    w.dispatch
  ];
  const dock = walkway(aisle);
  const last = "X".repeat(width).split("");
  last[Math.max(0, Math.min(width - 1, dock))] = "D";
  rows.push(last.join(""));
  return plan(rows, "My rectangle", w.bay_width, w.levels);
}

export const TEMPLATES: { id: string; name: string; note: string; make: () => FloorPlanSpec }[] = [
  {
    id: "l-shape",
    name: "L-shaped building",
    note: "Racks wrap round a corner",
    make: () => {
      const grid = aisleBlock(61, 44, [30]);
      cut(grid, 0, 17, 31, 60);
      return plan(join(grid), "L-shaped building");
    },
  },
  {
    id: "u-shape",
    name: "U-shaped building",
    note: "A courtyard cut out of the middle",
    make: () => {
      const grid = aisleBlock(61, 44, [12, 48]);
      cut(grid, 0, 16, 22, 38);
      return plan(join(grid), "U-shaped building");
    },
  },
  {
    id: "cross-dock",
    name: "Cross-dock",
    note: "Dispatch doors at both ends",
    make: () => {
      const grid = aisleBlock(61, 40, [15, 45]);
      grid[0] = Array.from({ length: 61 }, () => "X");
      grid[0][30] = "D";
      grid[1] = Array.from({ length: 61 }, () => ".");
      return plan(join(grid), "Cross-dock");
    },
  },
  {
    id: "islands",
    name: "Open floor with islands",
    note: "Rack islands and pillars",
    make: () => {
      const grid = Array.from({ length: 46 }, () => Array.from({ length: 70 }, () => "."));
      for (const top of [2, 24])
        for (const left of [2, 26, 50])
          for (let r = top; r < top + 17; r++)
            for (let c = left; c < left + 18; c++)
              if ([1, 2].includes((c - left) % 4)) grid[r][c] = "#";
      for (const [r, c] of [
        [21, 12],
        [21, 36],
        [21, 60],
        [10, 23],
        [32, 47],
      ])
        grid[r][c] = "X";
      grid[45] = Array.from({ length: 70 }, () => "X");
      grid[45][35] = "D";
      return plan(join(grid), "Open floor with islands", 1.2, 5);
    },
  },
  {
    id: "blank",
    name: "Blank floor",
    note: "Start from scratch",
    make: () => {
      const grid = Array.from({ length: 30 }, () => Array.from({ length: 40 }, () => "."));
      grid[29] = Array.from({ length: 40 }, () => "X");
      grid[29][20] = "D";
      return plan(join(grid), "My warehouse");
    },
  },
];

export function toFile(p: FloorPlanSpec): string {
  return JSON.stringify(p, null, 1);
}

export function fromFile(text: string, fallbackName = "Imported plan"): FloorPlanSpec {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    const data = JSON.parse(trimmed) as Partial<FloorPlanSpec>;
    if (!Array.isArray(data.rows)) throw new Error("the file has no rows");
    const result = check(
      plan(
        data.rows.map(String),
        data.name ?? fallbackName,
        Number(data.cell_size ?? 1.2),
        Number(data.levels ?? 4),
      ),
    );
    if (data.naming) result.naming = data.naming;
    if (data.codes) result.codes = data.codes;
    else if (Array.isArray(data.labels)) {
      const cells: [number, number][] = [];
      result.rows.forEach((row, r) => {
        for (let c = 0; c < row.length; c++) if (row[c] === "#") cells.push([r, c]);
      });
      if (data.labels.length === cells.length * result.levels) {
        const codes: Record<string, string> = {};
        cells.forEach(([r, c], i) => {
          for (let level = 0; level < result.levels; level++)
            codes[`${r + 1},${c + 1},${level + 1}`] = String(
              data.labels![i * result.levels + level],
            );
        });
        result.codes = codes;
      }
    }
    return result;
  }
  const rows = trimmed.split(/\r?\n/).map((row) => row.replace(/\s+$/, ""));
  return check(
    plan(resize(rows, Math.max(...rows.map((r) => r.length)), rows.length), fallbackName),
  );
}

function check(p: FloorPlanSpec): FloorPlanSpec {
  const width = p.rows[0]?.length ?? 0;
  if (!p.rows.length || !width) throw new Error("the plan is empty");
  if (p.rows.length > MAX_SIDE || width > MAX_SIDE)
    throw new Error(`the plan can be at most ${MAX_SIDE} by ${MAX_SIDE} cells`);
  if (p.rows.some((row) => row.length !== width))
    throw new Error("every row must have the same number of cells");
  const bad = [...new Set(p.rows.join("").replace(/[.#XD]/g, ""))];
  if (bad.length) throw new Error(`unknown cell codes ${bad.join("")}: use . # X D`);
  if (!(p.levels >= 1 && p.levels <= MAX_LEVELS)) throw new Error("levels must be 1 to 10");
  if (!(p.cell_size >= 0.2 && p.cell_size <= 10)) throw new Error("cell size must be 0.2 to 10 m");
  return p;
}
