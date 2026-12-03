import type { WhatIfCell } from "../data";

export const BUDGETS = [2, 5, 10, 20, 40, 80];
export const TIE_TOLERANCE = 0.02;

export interface Row {
  K: number;
  walk: number;
  moves: number;
  saved: number;
  net: number;
}

export function netHours(cell: WhatIfCell, minutesPerMove: number, volumeScale = 1): number {
  return cell.saved_h * volumeScale - (cell.moves * minutesPerMove) / 60;
}

export function rowsFor(
  grid: WhatIfCell[],
  rho: number,
  theta: number,
  minutesPerMove: number,
  volumeScale = 1,
): Row[] {
  return grid
    .filter((c) => c.rho === rho && c.theta === theta)
    .sort((a, b) => a.K - b.K)
    .map((c) => ({
      K: c.K,
      walk: c.walk_m,
      moves: c.moves,
      saved: c.saved_h * volumeScale,
      net: netHours(c, minutesPerMove, volumeScale),
    }));
}

export interface Recommendation {
  best: Row;
  chosen: Row | null;
  tied: boolean;
}

export function recommend(rows: Row[]): Recommendation {
  const best = rows.reduce((a, b) => (b.net > a.net ? b : a));
  if (best.net <= 0) return { best, chosen: null, tied: false };
  const floor = best.net - TIE_TOLERANCE * Math.abs(best.net);
  const chosen = rows
    .filter((r) => r.net >= floor)
    .reduce((a, b) => (b.walk < a.walk || (b.walk === a.walk && b.moves < a.moves) ? b : a));
  return { best, chosen, tied: chosen.K !== best.K };
}

export function niceTicks(values: number[], maxIntervals = 5): number[] {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const steps = [50, 100, 200, 250, 400, 500, 1000, 2000, 2500, 5000, 10000];
  const step = steps.find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= maxIntervals) ?? 10000;
  const start = Math.floor(lo / step) * step;
  const end = Math.max(Math.ceil(hi / step) * step, start + step);
  const ticks: number[] = [];
  for (let t = start; t <= end + 1e-9; t += step) ticks.push(t);
  return ticks;
}
