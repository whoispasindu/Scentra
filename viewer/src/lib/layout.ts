import type { WarehouseMeta } from "../data";

export const RAMP = ["#e3e7ee", "#cde2fb", "#9ec5f4", "#5598e7", "#256abf", "#0d366b"];
export const EMPTY = "#f1f0ed";

export interface Slot {
  aisle: number;
  bay: number;
  side: number;
  level: number;
  x: number;
  y: number;
}

export function slotsPerBay(w: WarehouseMeta): number {
  return w.sides * w.levels;
}

export function slotCount(w: WarehouseMeta): number {
  return w.aisles * w.bays * slotsPerBay(w);
}

export function slotAt(w: WarehouseMeta, s: number): Slot {
  const perBay = slotsPerBay(w);
  const aisle = Math.floor(s / (w.bays * perBay));
  const bay = Math.floor(s / perBay) % w.bays;
  const within = s % perBay;
  return {
    aisle,
    bay,
    side: Math.floor(within / w.levels),
    level: within % w.levels,
    x: aisle * w.aisle_pitch,
    y: (bay + 0.5) * w.bay_width,
  };
}

export function xDispatch(w: WarehouseMeta): number {
  const last = (w.aisles - 1) * w.aisle_pitch;
  return { left: 0, centre: last / 2, right: last }[w.dispatch];
}

export function binColor(ch: string): string {
  return ch === "-" ? EMPTY : RAMP[Number(ch)];
}

export function binRange(ch: string, edges: number[]): string {
  if (ch === "-") return "empty slot";
  const i = Number(ch);
  if (i === 0) return `trail below ${edges[0]}`;
  if (i === edges.length) return `trail ${edges[i - 1]}+`;
  return `trail ${edges[i - 1]}\u2013${edges[i]}`;
}

export function label(w: WarehouseMeta, s: number): string {
  const slot = slotAt(w, s);
  const side = w.sides === 2 ? "LR"[slot.side] : "F";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `A${pad(slot.aisle + 1)}-B${pad(slot.bay + 1)}-${side}${slot.level + 1}`;
}

export interface FaceCell {
  aisle: number;
  side: number;
  bay: number;
  bin: string;
}

export function hottestPerFace(w: WarehouseMeta, bins: string): FaceCell[] {
  const cells: FaceCell[] = [];
  const perBay = slotsPerBay(w);
  for (let aisle = 0; aisle < w.aisles; aisle++) {
    for (let side = 0; side < w.sides; side++) {
      for (let bay = 0; bay < w.bays; bay++) {
        let best = "-";
        for (let level = 0; level < w.levels; level++) {
          const ch = bins[aisle * w.bays * perBay + bay * perBay + side * w.levels + level];
          if (ch !== "-" && (best === "-" || ch > best)) best = ch;
        }
        cells.push({ aisle, side, bay, bin: best });
      }
    }
  }
  return cells;
}

export function faceX(w: WarehouseMeta, aisle: number, side: number): number {
  const offset = w.sides === 2 ? (side === 1 ? 0.15 : -1.1) : -0.475;
  return aisle * w.aisle_pitch + offset;
}
