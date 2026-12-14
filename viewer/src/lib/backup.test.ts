import { describe, expect, it } from "vitest";
import { href, parseHash } from "../route";
import { backupDue, backupName, writeBackup, type Backup } from "./backup";
import { packInBackground, PROFILE_FORMAT, unpackProfile, type Profile } from "./profiles";

const profile: Profile = {
  format: PROFILE_FORMAT,
  version: 1,
  id: "warehouse-abc-k3x9q1",
  name: "Kandy DC",
  created: "2026-12-01T00:00:00.000Z",
  updated: "2026-12-02T00:00:00.000Z",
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
  locations: null,
  uploads: [
    {
      id: "u1",
      name: "dec.csv",
      added: "2026-12-02T00:00:00.000Z",
      days: ["2026-12-01"],
      first_day: "2026-12-01",
      last_day: "2026-12-01",
      lines: 1,
      orders: 1,
      products: 1,
    },
  ],
  events: [],
};

function memoryFolder() {
  const files = new Map<string, Uint8Array>();
  const folder = {
    name: "Scentra",
    getFileHandle: async (name: string) => ({
      createWritable: async () => {
        let held = new Uint8Array();
        return {
          write: async (bytes: Uint8Array) => {
            held = new Uint8Array(bytes);
          },
          close: async () => {
            files.set(name, held);
          },
        };
      },
    }),
  };
  return { files, backup: { folder, saved: {} } as unknown as Backup };
}

describe("automatic backups", () => {
  const day = new Date("2026-12-02T10:00:00Z");

  it("keeps one file per warehouse per day, even when names look alike", () => {
    expect(backupName(profile, day)).toBe("kandy_dc_k3x9q1_2026-12-02.zip");
    const twin = { ...profile, id: "warehouse-abd-zz81mm", name: "Kandy (DC)" };
    expect(backupName(twin, day)).not.toBe(backupName(profile, day));
  });

  it("is due until the latest change has been written", () => {
    expect(backupDue(profile, undefined)).toBe(true);
    const record = { at: profile.updated, updated: profile.updated, file: "a.zip" };
    expect(backupDue(profile, record)).toBe(false);
    expect(backupDue({ ...profile, updated: "2026-12-03T00:00:00.000Z" }, record)).toBe(true);
  });

  it("writes a file that imports back to the same warehouse", async () => {
    const sales = { u1: "order,sku,date,name\n1,A,2026-12-01,Mug\n" };
    const { files, backup } = memoryFolder();
    const record = await writeBackup(backup, profile, await packInBackground(profile, sales));
    expect(record.updated).toBe(profile.updated);
    const back = unpackProfile(files.get(record.file)!);
    expect(back).toEqual({ profile, sales });
  });

  it("still writes after an earlier write failed", async () => {
    const broken = {
      folder: { getFileHandle: () => Promise.reject(new Error("gone")) },
      saved: {},
    } as unknown as Backup;
    await expect(writeBackup(broken, profile, new Uint8Array([1]))).rejects.toThrow("gone");
    const { files, backup } = memoryFolder();
    await writeBackup(backup, profile, new Uint8Array([1]));
    expect(files.size).toBe(1);
  });
});

describe("the introduction page", () => {
  it("has its own address beside the start page", () => {
    expect(parseHash("#/about").tab).toBe("about");
    expect(parseHash("#/").tab).toBe("home");
    expect(href({ tab: "about", day: null })).toBe("#/about");
  });
});
