import type { WarehouseMeta } from "../data";
import { slotAt, slotsPerBay, xDispatch } from "../lib/layout";

export type Point = [number, number];

export interface PickStop {
  line: number;
  at: number;
}

export interface WalkPlan {
  path: Point[];
  cumulative: number[];
  length: number;
  stops: PickStop[];
}

export function aisleOf(w: WarehouseMeta, slot: number): number {
  return Math.floor(slot / (w.bays * slotsPerBay(w)));
}

export function routePath(w: WarehouseMeta, slots: number[]): Point[] {
  const front = -w.cross_aisle / 2;
  const back = w.bays * w.bay_width + w.cross_aisle / 2;
  const xd = xDispatch(w);
  const dock: Point = [xd, front - w.depot_offset];
  const aisles = slots.map((s) => aisleOf(w, s));
  const visited = [...new Set(aisles)].sort((a, b) => a - b);
  const points: Point[] = [dock, [xd, front]];
  visited.forEach((aisle, i) => {
    const x = aisle * w.aisle_pitch;
    if (i === visited.length - 1 && visited.length % 2 === 1) {
      const turn = Math.max(
        ...slots.filter((_, k) => aisles[k] === aisle).map((s) => slotAt(w, s).y),
      );
      points.push([x, front], [x, turn], [x, front]);
    } else if (i % 2 === 0) points.push([x, front], [x, back]);
    else points.push([x, back], [x, front]);
  });
  points.push([xd, front], dock);
  return points;
}

export function planWalk(w: WarehouseMeta, slots: number[]): WalkPlan {
  const path = routePath(w, slots);
  const cumulative = [0];
  for (let i = 1; i < path.length; i++)
    cumulative.push(
      cumulative[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]),
    );
  const length = cumulative[cumulative.length - 1];
  const pending = slots.map((s, line) => ({
    line,
    x: aisleOf(w, s) * w.aisle_pitch,
    y: slotAt(w, s).y,
  }));
  const stops: PickStop[] = [];
  for (let i = 0; i + 1 < path.length && pending.length; i++) {
    const [x0, y0] = path[i];
    const [x1, y1] = path[i + 1];
    if (x0 !== x1) continue;
    const low = Math.min(y0, y1) - 1e-9;
    const high = Math.max(y0, y1) + 1e-9;
    for (let k = pending.length - 1; k >= 0; k--) {
      const p = pending[k];
      if (Math.abs(p.x - x0) < 1e-9 && p.y >= low && p.y <= high) {
        stops.push({ line: p.line, at: cumulative[i] + Math.abs(p.y - y0) });
        pending.splice(k, 1);
      }
    }
  }
  for (const p of pending) stops.push({ line: p.line, at: length });
  stops.sort((a, b) => a.at - b.at || a.line - b.line);
  return { path, cumulative, length, stops };
}

export function pointAt(plan: WalkPlan, distance: number): Point {
  const { path, cumulative } = plan;
  if (distance <= 0) return path[0];
  if (distance >= plan.length) return path[path.length - 1];
  let i = 1;
  while (cumulative[i] < distance) i++;
  const span = cumulative[i] - cumulative[i - 1] || 1;
  const t = (distance - cumulative[i - 1]) / span;
  return [
    path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t,
    path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t,
  ];
}

export function walkedPath(plan: WalkPlan, distance: number): Point[] {
  const { path, cumulative } = plan;
  const points: Point[] = [path[0]];
  for (let i = 1; i < path.length && cumulative[i] < distance; i++) points.push(path[i]);
  points.push(pointAt(plan, distance));
  return points;
}

export function picksDone(plan: WalkPlan, distance: number): number {
  let n = 0;
  while (n < plan.stops.length && plan.stops[n].at <= distance) n++;
  return n;
}
