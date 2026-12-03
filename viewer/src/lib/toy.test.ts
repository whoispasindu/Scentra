import { describe, expect, it } from "vitest";
import {
  createToy,
  deposit,
  drawPicks,
  evaporate,
  expectedWalk,
  heal,
  PRODUCTS,
  rng,
  SLOT_ORDER,
  SLOTS,
  TOY,
} from "./toy";

function day(toy: ReturnType<typeof createToy>, random: () => number) {
  for (const p of drawPicks(toy, random)) toy = deposit(toy, p);
  return heal(evaporate(toy)).toy;
}

describe("toy model", () => {
  it("puts one product in every slot", () => {
    const toy = createToy(rng(1));
    expect(new Set(toy.slotOf).size).toBe(PRODUCTS);
    expect(SLOT_ORDER[0]).toBeTypeOf("number");
    expect(SLOTS[SLOT_ORDER[0]].cost).toBeLessThanOrEqual(SLOTS[SLOT_ORDER[1]].cost);
  });

  it("is deterministic for a seed", () => {
    expect(drawPicks(createToy(rng(7)), rng(3))).toEqual(drawPicks(createToy(rng(7)), rng(3)));
  });

  it("evaporates by rho", () => {
    const toy = evaporate(deposit(createToy(rng(1)), 0));
    expect(toy.tau[0]).toBeCloseTo(1 - TOY.rho);
  });

  it("makes at most K swaps and only past the threshold", () => {
    let toy = createToy(rng(2));
    for (let p = 0; p < PRODUCTS; p++) for (let i = 0; i < p % 5; i++) toy = deposit(toy, p);
    const { swaps, toy: healed } = heal(toy);
    expect(swaps.length).toBeLessThanOrEqual(TOY.budget);
    for (const [p, q] of swaps) {
      expect(toy.tau[p]).toBeGreaterThan((1 + TOY.theta) * toy.tau[q]);
      expect(SLOTS[healed.slotOf[p]].cost).toBeLessThan(SLOTS[toy.slotOf[p]].cost);
    }
    expect(new Set(healed.slotOf).size).toBe(PRODUCTS);
  });

  it("walks less after a few weeks of healing", () => {
    const random = rng(5);
    let toy = createToy(random);
    const start = expectedWalk(toy);
    for (let d = 0; d < 20; d++) toy = day(toy, random);
    expect(expectedWalk(toy)).toBeLessThan(start);
  });
});
