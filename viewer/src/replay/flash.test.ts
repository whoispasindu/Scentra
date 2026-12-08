import { describe, expect, it } from "vitest";
import { flashSize, roomFor } from "./Scene";

describe("fast-forward flashes", () => {
  it("grow out of the rack, then sink back in without popping", () => {
    expect(flashSize(-0.1)).toBe(0);
    expect(flashSize(0)).toBe(1);
    expect(flashSize(0.2)).toBeCloseTo(1.5);
    expect(flashSize(0.999)).toBeLessThan(1);
    expect(flashSize(1)).toBe(0);
  });

  it("reserve room in steps so a new day rarely rebuilds the mesh", () => {
    expect(roomFor(3)).toBe(16);
    expect(roomFor(900)).toBe(1024);
    expect(roomFor(1024)).toBe(1024);
    expect(roomFor(1025)).toBe(2048);
  });
});
