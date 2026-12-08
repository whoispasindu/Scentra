import { describe, expect, it } from "vitest";
import {
  addUpload,
  lastDay,
  moveStatus,
  overlap,
  packProfile,
  PROFILE_FORMAT,
  replaySettings,
  setMoveStatus,
  uniqueName,
  unpackProfile,
  type Profile,
  type ProfileUpload,
} from "./profiles";

const upload = (id: string, days: string[]): ProfileUpload => ({
  id,
  name: `${id}.csv`,
  added: "2026-12-08T10:00:00.000Z",
  days,
  first_day: days[0] ?? null,
  last_day: days[days.length - 1] ?? null,
  lines: 10,
  orders: 3,
  products: 4,
});

const base: Profile = {
  format: PROFILE_FORMAT,
  version: 1,
  id: "p1",
  name: "Colombo DC",
  created: "2026-12-01T00:00:00.000Z",
  updated: "2026-12-01T00:00:00.000Z",
  exported: null,
  warehouse: {
    aisles: 4,
    bays: 5,
    levels: 2,
    sides: 2,
    aisle_pitch: 4,
    bay_width: 1.2,
    dispatch: "left",
  },
  params: { rho: 0.05, theta: 1, budget: 10, retarget: true },
  minutes_per_move: 5,
  mapping: { order_id: "Order", sku: "SKU", date: "Date" },
  dayfirst: false,
  locations: { name: "where.csv", text: "code,location\nA,A01-B01-L1\n" },
  uploads: [upload("u1", ["2026-12-01", "2026-12-02"])],
  events: [],
};

const move = { sku: "A", from_location: "A03-B02-L1", to_location: "A01-B01-L1", partner_sku: "B" };

describe("saved warehouse profiles", () => {
  it("replaces or keeps days that were already saved", () => {
    const next = upload("u2", ["2026-12-02", "2026-12-03"]);
    expect(overlap(base, next.days)).toEqual(["2026-12-02"]);
    const replaced = addUpload(base, next, "replace").profile;
    expect(replaced.uploads.map((u) => u.days)).toEqual([
      ["2026-12-01"],
      ["2026-12-02", "2026-12-03"],
    ]);
    const kept = addUpload(base, next, "keep").profile;
    expect(kept.uploads.map((u) => u.days)).toEqual([["2026-12-01", "2026-12-02"], ["2026-12-03"]]);
    expect(lastDay(kept)).toBe("2026-12-03");
  });

  it("drops an upload left with no days of its own", () => {
    const same = upload("u2", ["2026-12-01", "2026-12-02"]);
    const { profile, removed } = addUpload(base, same, "replace");
    expect(removed).toEqual(["u1"]);
    expect(profile.uploads.map((u) => u.id)).toEqual(["u2"]);
    expect(addUpload(base, same, "keep").removed).toEqual(["u2"]);
  });

  it("records one status per move, and clears it", () => {
    const done = setMoveStatus(base, "2026-12-02", move, "done");
    expect(moveStatus(done, "2026-12-02", "A")).toBe("done");
    const skipped = setMoveStatus(done, "2026-12-02", move, "skipped");
    expect(skipped.events).toHaveLength(1);
    expect(moveStatus(skipped, "2026-12-02", "A")).toBe("skipped");
    expect(setMoveStatus(skipped, "2026-12-02", move, null).events).toHaveLength(0);
    expect(moveStatus(done, "2026-12-01", "A")).toBeNull();
  });

  it("exports to a zip and imports it back unchanged", () => {
    const profile = setMoveStatus(base, "2026-12-02", move, "done");
    const sales = { u1: "order,sku,date,name\n1,A,2026-12-01,Mug\n" };
    const bytes = packProfile(profile, sales, { layout_csv: "code,name,location,fixed\n" });
    const back = unpackProfile(bytes);
    expect(back.profile).toEqual(profile);
    expect(back.sales).toEqual(sales);
    expect(replaySettings(back.profile, back.sales).uploads[0]).toEqual({
      text: sales.u1,
      days: ["2026-12-01", "2026-12-02"],
    });
  });

  it("names a new warehouse so it never clashes with a saved one", () => {
    expect(uniqueName("My warehouse", [])).toBe("My warehouse");
    const two = [base, { ...base, id: "p2", name: "colombo dc 2" }];
    expect(uniqueName("Colombo DC", two)).toBe("Colombo DC 3");
  });

  it("refuses files that are not profile exports", () => {
    expect(() => unpackProfile(new Uint8Array([1, 2, 3]))).toThrow(/not a Scentra profile/);
  });
});
