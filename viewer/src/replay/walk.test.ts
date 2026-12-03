import { describe, expect, it } from "vitest";
import dayFile from "../../public/data/days/2011-06-15.json";
import indexFile from "../../public/data/index.json";
import ordersFile from "../../public/data/orders/2011-06-15.json";
import type { Day, Index } from "../data";
import type { DayOrders } from "./script";
import { picksDone, planWalk, pointAt, routePath, walkedPath } from "./walk";

const w = (indexFile as unknown as Index).warehouse;
const day = dayFile as unknown as Day;
const listed = ordersFile as unknown as DayOrders;

describe("walking routes", () => {
  it("draws the same S-shape route as the engine", () => {
    const order = listed.orders.find((o) => o.id === day.route_order.id)!;
    expect(routePath(w, order.static)).toEqual(day.route_order.static.path);
    expect(routePath(w, order.trail)).toEqual(day.route_order.trail.path);
  });

  it("walks exactly the metres the engine measured, for every order of the day", () => {
    for (const order of listed.orders) {
      expect(planWalk(w, order.static).length).toBeCloseTo(order.static_m, 0);
      expect(planWalk(w, order.trail).length).toBeCloseTo(order.trail_m, 0);
    }
  });

  it("stops once at every pick, in walking order", () => {
    for (const order of listed.orders.slice(0, 20)) {
      const plan = planWalk(w, order.trail);
      expect(plan.stops.map((s) => s.line).sort((a, b) => a - b)).toEqual(
        order.trail.map((_, i) => i),
      );
      const at = plan.stops.map((s) => s.at);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(Math.max(...at)).toBeLessThan(plan.length);
      expect(picksDone(plan, plan.length)).toBe(order.trail.length);
      expect(picksDone(plan, 0)).toBe(0);
    }
  });

  it("finds points along the way", () => {
    const plan = planWalk(w, listed.orders[0].static);
    expect(pointAt(plan, 0)).toEqual(plan.path[0]);
    expect(pointAt(plan, plan.length)).toEqual(plan.path[plan.path.length - 1]);
    const half = walkedPath(plan, plan.length / 2);
    expect(half[half.length - 1]).toEqual(pointAt(plan, plan.length / 2));
    expect(half.length).toBeLessThan(plan.path.length + 1);
  });
});
