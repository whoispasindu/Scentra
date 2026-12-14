import { strFromU8, strToU8, unzipSync, zip, zipSync } from "fflate";
import type { Mapping } from "../engine/messages";
import type { FloorPlanSpec, RectangleSpec } from "./floorplan";
import { toCsv } from "./naming";

export const PROFILE_FORMAT = "scentra-profile";
export const PROFILE_VERSION = 1;

export interface ProfileUpload {
  id: string;
  name: string;
  added: string;
  days: string[];
  first_day: string | null;
  last_day: string | null;
  lines: number;
  orders: number;
  products: number;
}

export type MoveStatus = "done" | "skipped";

export type ProfileEvent =
  | {
      id: string;
      at: string;
      kind: MoveStatus;
      night: string;
      sku: string;
      from: string;
      to: string;
      partner: string;
    }
  | { id: string; at: string; kind: "manual"; night: string; sku: string; to: string; note: string }
  | { id: string; at: string; kind: "resync"; night: string; name: string; text: string };

export interface Profile {
  format: typeof PROFILE_FORMAT;
  version: number;
  id: string;
  name: string;
  created: string;
  updated: string;
  exported: string | null;
  warehouse: RectangleSpec | FloorPlanSpec;
  params: { rho: number; theta: number; budget: number; retarget: boolean };
  minutes_per_move: number;
  mapping: Mapping;
  dayfirst: boolean;
  locations: { name: string; text: string } | null;
  uploads: ProfileUpload[];
  events: ProfileEvent[];
}

export type Sales = Record<string, string>;

export function newId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

export const now = () => new Date().toISOString();

export function savedDays(profile: Profile): Set<string> {
  return new Set(profile.uploads.flatMap((u) => u.days));
}

export function overlap(profile: Profile, days: string[]): string[] {
  const saved = savedDays(profile);
  return days.filter((d) => saved.has(d));
}

export function addUpload(
  profile: Profile,
  upload: ProfileUpload,
  keep: "replace" | "keep",
): { profile: Profile; removed: string[] } {
  const incoming = new Set(upload.days);
  const saved = savedDays(profile);
  const uploads =
    keep === "replace"
      ? profile.uploads.map((u) => ({ ...u, days: u.days.filter((d) => !incoming.has(d)) }))
      : profile.uploads;
  const added =
    keep === "keep" ? { ...upload, days: upload.days.filter((d) => !saved.has(d)) } : upload;
  const all = [...uploads, added];
  const removed = all.filter((u) => u.days.length === 0).map((u) => u.id);
  return {
    profile: { ...profile, uploads: all.filter((u) => u.days.length > 0), updated: now() },
    removed,
  };
}

export function removeUpload(profile: Profile, id: string): Profile {
  return { ...profile, uploads: profile.uploads.filter((u) => u.id !== id), updated: now() };
}

export function lastDay(profile: Profile): string | null {
  const days = [...savedDays(profile)].sort();
  return days.length ? days[days.length - 1] : null;
}

export interface PlannedMove {
  sku: string;
  from_location: string;
  to_location: string;
  partner_sku: string;
}

export function moveStatus(profile: Profile, night: string, sku: string): MoveStatus | null {
  const found = profile.events.find(
    (e) => (e.kind === "done" || e.kind === "skipped") && e.night === night && e.sku === sku,
  );
  return found ? (found.kind as MoveStatus) : null;
}

export function setMoveStatus(
  profile: Profile,
  night: string,
  move: PlannedMove,
  status: MoveStatus | null,
): Profile {
  const events = profile.events.filter(
    (e) =>
      !((e.kind === "done" || e.kind === "skipped") && e.night === night && e.sku === move.sku),
  );
  if (status)
    events.push({
      id: newId("move"),
      at: now(),
      kind: status,
      night,
      sku: move.sku,
      from: move.from_location,
      to: move.to_location,
      partner: move.partner_sku,
    });
  return { ...profile, events, updated: now() };
}

export function addEvent(profile: Profile, event: ProfileEvent): Profile {
  return { ...profile, events: [...profile.events, event], updated: now() };
}

export function removeEvent(profile: Profile, id: string): Profile {
  return { ...profile, events: profile.events.filter((e) => e.id !== id), updated: now() };
}

export function replaySettings(profile: Profile, sales: Sales) {
  return {
    warehouse: profile.warehouse,
    params: profile.params,
    minutes_per_move: profile.minutes_per_move,
    locations: profile.locations?.text ?? null,
    uploads: profile.uploads.map((u) => ({ text: sales[u.id] ?? "", days: u.days })),
    events: profile.events,
  };
}

export function changesCsv(profile: Profile): string {
  const rows = [...profile.events]
    .sort((a, b) => (a.night + a.at).localeCompare(b.night + b.at))
    .map((e) =>
      e.kind === "resync"
        ? [e.night, e.kind, "", "", "", "", `new locations file ${e.name}`, e.at]
        : e.kind === "manual"
          ? [e.night, e.kind, e.sku, "", e.to, "", e.note, e.at]
          : [e.night, e.kind, e.sku, e.from, e.to, e.partner, "", e.at],
    );
  return toCsv([
    [
      "night",
      "change",
      "sku",
      "from_location",
      "to_location",
      "partner_sku",
      "note",
      "recorded_at",
    ],
    ...rows,
  ]);
}

const safe = (name: string) => name.replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "") || "file";

export function salesPath(upload: ProfileUpload): string {
  return `sales/${upload.id}_${safe(upload.name.replace(/\.[^.]+$/, ""))}.csv`;
}

export function exportName(profile: Profile, date = new Date()): string {
  return `${safe(profile.name).toLowerCase()}_${date.toISOString().slice(0, 10)}.zip`;
}

const README = `Scentra warehouse profile

profile.json        everything the app needs to restore this profile (import it on the
                    My warehouse page); the files below are for reading in Excel
sales/              one file per sales upload: order, sku, date, name (name on a
                    product's first line only); profile.json lists the days each one adds
locations.csv       the locations file the profile started from (if any)
changes.csv         every move marked done or skipped, and every manual change
current_layout.csv  where every product is now, as Scentra understands it
tonight_moves.csv   the move list for the coming night
`;

interface Extras {
  layout_csv?: string;
  moves_csv?: string;
}

function profileFiles(profile: Profile, sales: Sales, extras: Extras): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {
    "profile.json": strToU8(JSON.stringify(profile, null, 1)),
    "README.txt": strToU8(README),
    "changes.csv": strToU8(changesCsv(profile)),
  };
  for (const upload of profile.uploads) files[salesPath(upload)] = strToU8(sales[upload.id] ?? "");
  if (profile.locations) files["locations.csv"] = strToU8(profile.locations.text);
  if (extras.layout_csv) files["current_layout.csv"] = strToU8(extras.layout_csv);
  if (extras.moves_csv) files["tonight_moves.csv"] = strToU8(extras.moves_csv);
  return files;
}

export function packProfile(profile: Profile, sales: Sales, extras: Extras = {}): Uint8Array {
  return zipSync(profileFiles(profile, sales, extras), { level: 6 });
}

export function packInBackground(
  profile: Profile,
  sales: Sales,
  extras: Extras = {},
): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    zip(profileFiles(profile, sales, extras), { level: 6 }, (error, bytes) =>
      error ? reject(error) : resolve(bytes),
    ),
  );
}

export function unpackProfile(bytes: Uint8Array): { profile: Profile; sales: Sales } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error("this is not a Scentra profile export (.zip)");
  }
  const raw = files["profile.json"];
  if (!raw) throw new Error("profile.json is missing from this zip");
  const profile = JSON.parse(strFromU8(raw)) as Profile;
  if (profile.format !== PROFILE_FORMAT) throw new Error("profile.json is not a Scentra profile");
  if (profile.version > PROFILE_VERSION)
    throw new Error("this profile was saved by a newer version of Scentra");
  const sales: Sales = {};
  for (const upload of profile.uploads) {
    const file = files[salesPath(upload)];
    if (!file) throw new Error(`${salesPath(upload)} is missing from this zip`);
    sales[upload.id] = strFromU8(file);
  }
  return { profile, sales };
}

const DB_NAME = "scentra";
const PROFILES = "profiles";
const SALES = "sales";
const SETTINGS = "settings";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROFILES))
        db.createObjectStore(PROFILES, { keyPath: "id" });
      if (!db.objectStoreNames.contains(SALES)) db.createObjectStore(SALES);
      if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("could not open browser storage"));
  });
}

async function transact<T>(
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = work(tx);
    tx.oncomplete = () => {
      db.close();
      resolve(request ? request.result : undefined);
    };
    tx.onerror = () => reject(tx.error ?? new Error("browser storage failed"));
    tx.onabort = () => reject(tx.error ?? new Error("browser storage was full or blocked"));
  });
}

export async function listProfiles(): Promise<Profile[]> {
  const found = await transact<Profile[]>([PROFILES], "readonly", (tx) =>
    tx.objectStore(PROFILES).getAll(),
  );
  return (found ?? []).sort((a, b) => b.updated.localeCompare(a.updated));
}

export async function saveProfile(profile: Profile, sales: Sales = {}, drop: string[] = []) {
  await transact([PROFILES, SALES], "readwrite", (tx) => {
    tx.objectStore(PROFILES).put(profile);
    for (const [id, text] of Object.entries(sales)) tx.objectStore(SALES).put(text, id);
    for (const id of drop) tx.objectStore(SALES).delete(id);
  });
}

export async function loadSales(profile: Profile): Promise<Sales> {
  const sales: Sales = {};
  await transact([SALES], "readonly", (tx) => {
    const store = tx.objectStore(SALES);
    for (const upload of profile.uploads) {
      const request = store.get(upload.id);
      request.onsuccess = () => {
        sales[upload.id] = (request.result as string | undefined) ?? "";
      };
    }
  });
  return sales;
}

export async function deleteProfile(profile: Profile) {
  await transact([PROFILES, SALES], "readwrite", (tx) => {
    tx.objectStore(PROFILES).delete(profile.id);
    for (const upload of profile.uploads) tx.objectStore(SALES).delete(upload.id);
  });
}

export async function loadSetting<T>(key: string): Promise<T | undefined> {
  return transact<T>([SETTINGS], "readonly", (tx) => tx.objectStore(SETTINGS).get(key));
}

export async function saveSetting(key: string, value: unknown) {
  await transact([SETTINGS], "readwrite", (tx) => {
    const store = tx.objectStore(SETTINGS);
    if (value === undefined) store.delete(key);
    else store.put(value, key);
  });
}

export async function keepStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

const ACTIVE_KEY = "scentra.profile";
const CHOSEN_KEY = "scentra.profile.chosen";

export function activeProfileId(): string | null {
  return localStorage.getItem(ACTIVE_KEY);
}

export function chooseProfile(id: string) {
  localStorage.setItem(ACTIVE_KEY, id);
  sessionStorage.setItem(CHOSEN_KEY, id);
}

export function chosenThisVisit(): boolean {
  return sessionStorage.getItem(CHOSEN_KEY) !== null;
}

export function daysSaved(profile: Profile): number {
  return savedDays(profile).size;
}

export function uniqueName(base: string, profiles: Profile[]): string {
  const taken = new Set(profiles.map((p) => p.name.trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`.toLowerCase())) n++;
  return `${base} ${n}`;
}
