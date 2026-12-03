import { describe, expect, it } from "vitest";
import type { WhatIfCell } from "../data";
import { netHours, niceTicks, recommend, rowsFor } from "./whatif";

const grid: WhatIfCell[] = [
  { rho: 0.02, theta: 0.5, K: 2, walk_m: 357.7, moves: 541, saved_h: 277.5 },
  { rho: 0.02, theta: 0.5, K: 5, walk_m: 341.0, moves: 1340, saved_h: 369.2 },
  { rho: 0.02, theta: 0.5, K: 10, walk_m: 318.7, moves: 2824, saved_h: 491.4 },
  { rho: 0.02, theta: 0.5, K: 20, walk_m: 309.1, moves: 5111, saved_h: 544.5 },
  { rho: 0.05, theta: 1.0, K: 10, walk_m: 308.9, moves: 3040, saved_h: 520.0 },
];

describe("net hours", () => {
  it("subtracts move labour from walking saved", () => {
    expect(netHours(grid[2], 5)).toBeCloseTo(491.4 - (2824 * 5) / 60);
  });
  it("scales walking but not moves with volume", () => {
    expect(netHours(grid[2], 5, 2)).toBeCloseTo(2 * 491.4 - (2824 * 5) / 60);
  });
});

describe("recommendation tie rule", () => {
  it("prefers less walking within 2% of the best net (Round 1 table)", () => {
    const rows = rowsFor(grid, 0.02, 0.5, 5);
    const rec = recommend(rows);
    expect(rec.best.K).toBe(5);
    expect(rec.chosen?.K).toBe(10);
    expect(rec.tied).toBe(true);
  });
  it("recommends staying static when nothing pays back", () => {
    const rec = recommend(rowsFor(grid, 0.02, 0.5, 60));
    expect(rec.chosen).toBeNull();
  });
});

describe("ticks", () => {
  it("always include zero and cover the data", () => {
    const ticks = niceTicks([-362, 258, 397]);
    expect(ticks).toContain(0);
    expect(ticks[0]).toBeLessThanOrEqual(-362);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(397);
    expect(ticks.length).toBeLessThanOrEqual(6);
  });
});
