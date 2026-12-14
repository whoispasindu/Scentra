import { describe, expect, it } from "vitest";
import { counted, walkingChange } from "./format";

describe("order labels", () => {
  it("says more, less or the same instead of a negative saving", () => {
    expect(walkingChange(100, 79)).toBe("21% less walking");
    expect(walkingChange(100, 259)).toBe("159% more walking");
    expect(walkingChange(100, 100.2)).toBe("same walking");
  });

  it("uses the singular for one", () => {
    expect(counted(1, "line")).toBe("1 line");
    expect(counted(16, "line")).toBe("16 lines");
  });
});
