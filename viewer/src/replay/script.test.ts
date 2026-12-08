import { describe, expect, it } from "vitest";
import {
  locate,
  moveProgress,
  nightScript,
  orderScript,
  quickScript,
  rushTimes,
  walkSeconds,
  watchScript,
  type OrderEntry,
} from "./script";

const order = (id: number, static_m: number, trail_m: number): OrderEntry => ({
  id: String(id),
  static_m,
  trail_m,
  items: [0, 1],
  static: [10, 20],
  trail: [1, 2],
});

const orders = Array.from({ length: 40 }, (_, i) => order(i, 300 + i, 200 + i));

describe("replay scripts", () => {
  it("walks the first orders in full, fast-forwards the rest, then runs the night", () => {
    const script = watchScript(orders, 5, 3);
    expect(script.segments.map((s) => s.kind)).toEqual([
      "order",
      "order",
      "order",
      "rush",
      "night",
    ]);
    expect(script.segments[0].duration).toBeCloseTo(walkSeconds(orders[0]));
    const rush = script.segments[3];
    expect(rush.kind === "rush" && [rush.from, rush.to]).toEqual([3, 40]);
    expect(script.total).toBeCloseTo(script.segments.reduce((sum, s) => sum + s.duration, 0));
    expect(script.loop).toBe(false);
  });

  it("skips the fast-forward when every order is walked", () => {
    const script = watchScript(orders.slice(0, 2), 0, 3);
    expect(script.segments.map((s) => s.kind)).toEqual(["order", "order", "night"]);
  });

  it("fits a quick day into the timeline's second", () => {
    const script = quickScript(orders, 10, 0.25);
    expect(script.total).toBeCloseTo(0.25);
    const night = script.segments[1];
    expect(night.kind).toBe("night");
    if (night.kind === "night") expect(moveProgress(night, night.duration, 9)).toBe(1);
  });

  it("keeps the night in the same place while a quick day's orders load", () => {
    const loading = quickScript([], 6, 0.9);
    const loaded = quickScript(orders, 6, 0.9);
    expect(loading.segments.map((s) => s.kind)).toEqual(["rush", "night"]);
    expect(loading.segments.map((s) => s.start)).toEqual(loaded.segments.map((s) => s.start));
    expect(locate(loading, 0.05)?.segment.kind).toBe("rush");
  });

  it("finds the segment for a moment and loops single replays", () => {
    const script = watchScript(orders, 2, 1);
    expect(locate(script, 0)?.segment.kind).toBe("order");
    expect(locate(script, script.total + 5)?.segment.kind).toBe("night");
    expect(orderScript(orders[4], 4).loop).toBe(true);
    expect(nightScript(3).segments[0].kind).toBe("night");
  });

  it("starts fast-forward flashes in order, inside the segment", () => {
    const times = rushTimes(orders, 3, 40, 2);
    expect(times).toHaveLength(37);
    expect(times[0]).toBe(0);
    expect(Math.max(...times)).toBeLessThan(2);
  });
});
