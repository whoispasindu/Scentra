import { analyse, toFile, type FloorPlanSpec } from "./floorplan";

export interface NamingRule {
  pattern: string;
  runs: "columns" | "rows";
  pairFaces: boolean;
  aisleFrom: "start" | "end";
  bayFrom: "dispatch" | "start" | "end";
  aisleStyle: "number" | "letter";
  levelStyle: "number" | "letter";
  aisleDigits: number;
  bayDigits: number;
}

export const DEFAULT_RULE: NamingRule = {
  pattern: "A{aisle}-B{bay}-{side}{level}",
  runs: "columns",
  pairFaces: true,
  aisleFrom: "start",
  bayFrom: "dispatch",
  aisleStyle: "number",
  levelStyle: "number",
  aisleDigits: 2,
  bayDigits: 2,
};

export const TOKENS: { token: string; text: string }[] = [
  { token: "{aisle}", text: "aisle" },
  { token: "{bay}", text: "bay" },
  { token: "{side}", text: "side L/R" },
  { token: "{level}", text: "level" },
  { token: "{row}", text: "grid row" },
  { token: "{column}", text: "grid column" },
];

export interface RackPart {
  row: number;
  col: number;
  aisle: number;
  bay: number;
  side: string;
}

export function letters(n: number): string {
  let text = "";
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26))
    text = String.fromCharCode(65 + ((k - 1) % 26)) + text;
  return text;
}

const pad = (n: number, digits: number) => String(n).padStart(digits, "0");

export const codeKey = (row: number, col: number, level: number) => `${row},${col},${level}`;

export function racksOf(p: FloorPlanSpec): [number, number][] {
  const racks: [number, number][] = [];
  p.rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) if (row[c] === "#") racks.push([r, c]);
  });
  return racks;
}

export function rackParts(p: FloorPlanSpec, rule: NamingRule = DEFAULT_RULE): RackPart[] {
  const racks = racksOf(p);
  const h = p.rows.length;
  const w = p.rows[0]?.length ?? 0;
  const walk = (r: number, c: number) =>
    r >= 0 && r < h && c >= 0 && c < w && (p.rows[r][c] === "." || p.rows[r][c] === "D");
  const byColumns = rule.runs === "columns";
  const line = ([r, c]: [number, number]) => (byColumns ? c : r);
  const along = ([r, c]: [number, number]) => (byColumns ? r : c);
  const faces = new Map<number, { before: number; after: number }>();
  for (const cell of racks) {
    const [r, c] = cell;
    const f = faces.get(line(cell)) ?? { before: 0, after: 0 };
    if (byColumns ? walk(r, c - 1) : walk(r - 1, c)) f.before++;
    if (byColumns ? walk(r, c + 1) : walk(r + 1, c)) f.after++;
    faces.set(line(cell), f);
  }
  const keyOf = (l: number): [number, string] => {
    if (!rule.pairFaces) return [l, ""];
    const f = faces.get(l) ?? { before: 0, after: 0 };
    if (f.after > 0 && f.after >= f.before) return [l + 1, "L"];
    if (f.before > 0) return [l - 1, "R"];
    return [l + 0.25, ""];
  };
  const keys = racks.map((cell) => keyOf(line(cell)));
  const order = [...new Set(keys.map(([k]) => k))].sort((a, b) => a - b);
  if (rule.aisleFrom === "end") order.reverse();
  const aisleOf = new Map(order.map((k, i) => [k, i + 1]));
  const reach = analyse(p).rackReach;
  const positions = new Map<number, number[]>();
  const nearAt = new Map<number, Map<number, number>>();
  racks.forEach((cell, i) => {
    const k = keys[i][0];
    positions.set(k, [...(positions.get(k) ?? []), along(cell)]);
    const m = nearAt.get(k) ?? new Map<number, number>();
    const s = reach[i] >= 0 ? reach[i] : Infinity;
    m.set(along(cell), Math.min(m.get(along(cell)) ?? Infinity, s));
    nearAt.set(k, m);
  });
  const bayIndex = new Map<number, Map<number, number>>();
  for (const [k, list] of positions) {
    const sorted = [...new Set(list)].sort((a, b) => a - b);
    const m = nearAt.get(k)!;
    const descending =
      rule.bayFrom === "end" ||
      (rule.bayFrom === "dispatch" && m.get(sorted[sorted.length - 1])! < m.get(sorted[0])!);
    if (descending) sorted.reverse();
    bayIndex.set(k, new Map(sorted.map((a, i) => [a, i + 1])));
  }
  return racks.map((cell, i) => ({
    row: cell[0],
    col: cell[1],
    aisle: aisleOf.get(keys[i][0])!,
    bay: bayIndex.get(keys[i][0])!.get(along(cell))!,
    side: keys[i][1],
  }));
}

export function formatCode(part: RackPart, level: number, rule: NamingRule): string {
  const values: Record<string, string> = {
    "{aisle}":
      rule.aisleStyle === "letter" ? letters(part.aisle) : pad(part.aisle, rule.aisleDigits),
    "{bay}": pad(part.bay, rule.bayDigits),
    "{side}": part.side,
    "{level}": rule.levelStyle === "letter" ? letters(level + 1) : String(level + 1),
    "{row}": pad(part.row + 1, 2),
    "{column}": pad(part.col + 1, 2),
  };
  return rule.pattern.replace(/\{(aisle|bay|side|level|row|column)\}/g, (t) => values[t]);
}

export function generateLabels(p: FloorPlanSpec): string[] {
  const rule = p.naming ?? DEFAULT_RULE;
  const codes = p.codes ?? {};
  return rackParts(p, rule).flatMap((part) =>
    Array.from({ length: p.levels }, (_, level) => {
      const own = codes[codeKey(part.row + 1, part.col + 1, level + 1)];
      return own?.trim() || formatCode(part, level, rule);
    }),
  );
}

export function duplicates(labels: string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const code of labels) {
    if (seen.has(code)) repeated.add(code);
    seen.add(code);
  }
  return [...repeated];
}

export const LOCATION_HEADER = ["row", "column", "level", "location"];

export function locationRows(p: FloorPlanSpec, labels = generateLabels(p)): string[][] {
  return racksOf(p).flatMap(([r, c], i) =>
    Array.from({ length: p.levels }, (_, level) => [
      String(r + 1),
      String(c + 1),
      String(level + 1),
      labels[i * p.levels + level],
    ]),
  );
}

export function toCsv(rows: string[][]): string {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((row) => row.map(cell).join(",")).join("\n") + "\n";
}

function splitLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else current += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      out.push(current);
      current = "";
    } else current += ch;
  }
  out.push(current);
  return out.map((v) => v.trim());
}

export interface CodeImport {
  codes: Record<string, string>;
  applied: number;
  problems: string[];
}

export function parseLocationCsv(text: string, p: FloorPlanSpec): CodeImport {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim());
  if (!lines.length) return { codes: {}, applied: 0, problems: ["The file is empty."] };
  const delimiter = [",", ";", "\t"].sort(
    (a, b) => lines[0].split(b).length - lines[0].split(a).length,
  )[0];
  const first = splitLine(lines[0], delimiter).map((v) => v.toLowerCase());
  const hasHeader = first.some((v) => /^(row|column|col|level|location|code)/.test(v));
  const find = (names: RegExp, fallback: number) => {
    const i = first.findIndex((v) => names.test(v));
    return hasHeader && i >= 0 ? i : fallback;
  };
  const at = {
    row: find(/^row/, 0),
    col: find(/^(column|col)/, 1),
    level: find(/^level/, 2),
    code: find(/^(location|code)/, 3),
  };
  const racks = new Set(racksOf(p).map(([r, c]) => `${r + 1},${c + 1}`));
  const codes: Record<string, string> = {};
  const problems: string[] = [];
  const body = hasHeader ? lines.slice(1) : lines;
  body.forEach((line, i) => {
    const v = splitLine(line, delimiter);
    const number = hasHeader ? i + 2 : i + 1;
    const row = Number(v[at.row]);
    const col = Number(v[at.col]);
    const level = Number(v[at.level]);
    const code = v[at.code] ?? "";
    if (!Number.isInteger(row) || !Number.isInteger(col) || !Number.isInteger(level))
      problems.push(`Line ${number}: row, column and level must be whole numbers.`);
    else if (!racks.has(`${row},${col}`))
      problems.push(`Line ${number}: row ${row}, column ${col} is not a rack in this plan.`);
    else if (level < 1 || level > p.levels)
      problems.push(`Line ${number}: level ${level} is outside 1 to ${p.levels}.`);
    else if (!code) problems.push(`Line ${number}: the location code is empty.`);
    else codes[codeKey(row, col, level)] = code;
  });
  return { codes, applied: Object.keys(codes).length, problems };
}

export function withLabels(p: FloorPlanSpec): FloorPlanSpec {
  return { ...p, labels: generateLabels(p) };
}

export function planFile(p: FloorPlanSpec): string {
  return toFile(withLabels(p));
}
