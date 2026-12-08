import type { FloorPlanSpec, RectangleSpec } from "../lib/floorplan";

export interface Mapping {
  order_id: string;
  sku: string;
  date: string;
  quantity?: string;
  name?: string;
}

export interface Inspection {
  headers: string[];
  guess: Record<"order_id" | "sku" | "date" | "quantity" | "price" | "name", string | null>;
  rows: number;
  preview: string[][];
}

export interface CheckReport {
  rows_read: number;
  rows_kept: number;
  orders: number;
  skus: number;
  days: number;
  first_day: string | null;
  last_day: string | null;
  skipped: Record<string, number>;
  warnings: string[];
}

export interface CheckResult {
  report: CheckReport;
  days: string[];
}

export interface RunSettings {
  warehouse: RectangleSpec | FloorPlanSpec;
  params: { rho: number; theta: number; budget: number; retarget: boolean };
  split: string | null;
  seed: number;
  minutes_per_move: number;
  stress: { extra_orders: number; scan_loss: number; block_days: number };
  locations?: string | null;
}

export type Policy = "current" | "static" | "quarterly" | "scentra";

export interface PolicySummary {
  policy: Policy;
  metres_per_order: number;
  walking_saved_pct: number;
  moves: number;
  start_moves: number;
  walking_hours_saved: number;
  net_labour_hours: number;
}

export interface TonightMove {
  order: number;
  sku: string;
  product: string;
  trail: number;
  from_location: string;
  to_location: string;
  partner_sku: string;
  partner_product: string;
  partner_trail: number | "";
  moves: number;
}

export interface StartSummary {
  listed_in_orders: number;
  fixed: number;
  not_in_orders: number;
  unlisted: number;
}

export interface LocationsCheck {
  lines: number;
  placed: number;
  fixed: number;
  problems: string[];
  problem_count: number;
  columns: Record<"code" | "name" | "location" | "fixed", string | null>;
  slots: number;
  in_orders: number | null;
}

export interface RunResult {
  baseline: "current" | "static";
  start: StartSummary | null;
  split_date: string;
  minutes_per_move: number;
  summary: PolicySummary[];
  monthly_metres_per_order: Record<string, Record<string, number>>;
  tonight_date: string | null;
  tonight: TonightMove[];
  warnings: string[];
  move_list_csv: string;
  orders_tested: number;
}

export interface ProfileSalesResult {
  report: CheckReport;
  days: string[];
  csv: string;
}

export interface ProfileMove {
  order: number;
  sku: string;
  product: string;
  trail: number;
  from_location: string;
  to_location: string;
  partner_sku: string;
  partner_product: string;
  moves: number;
  status: "open" | "done" | "skipped";
}

export interface ProfileState {
  days: number;
  first_day: string | null;
  last_day: string | null;
  lines: number;
  orders: number;
  products: number;
  placed: number;
  fixed: number;
  slots: number;
  assumed_start: boolean;
  tonight: { night: string; moves: ProfileMove[] } | null;
  nights: { night: string; suggested: number; done: number; skipped: number; extra: number }[];
  unplaced: { sku: string; product: string; picks: number; trail: number; suggested: string }[];
  unplaced_count: number;
  walk: { date: string; orders: number; actual: number | null; unchanged: number | null }[];
  totals: {
    done_moves: number;
    manual_moves: number;
    walk_actual: number | null;
    walk_unchanged: number | null;
    saved_pct: number;
    walk_hours_saved: number;
    move_hours: number;
    net_hours: number;
  };
  warnings: string[];
  layout_csv: string;
}

export interface ProfileReplay {
  warehouse: RectangleSpec | FloorPlanSpec;
  params: RunSettings["params"];
  minutes_per_move: number;
  locations: string | null;
  uploads: { text: string; days: string[] }[];
  events: unknown[];
}

export interface ScenarioRun {
  id: string;
  passed: boolean | null;
  result: string;
  headline: string;
  headline_note: string;
  seeds: number[];
  seconds: number;
}

export type Request =
  | { id: number; type: "init"; bundleUrl: string }
  | { id: number; type: "inspect"; name: string; bytes: ArrayBuffer }
  | { id: number; type: "check"; mapping: Mapping; dayfirst: boolean }
  | { id: number; type: "run"; mapping: Mapping; dayfirst: boolean; settings: RunSettings }
  | {
      id: number;
      type: "locations";
      text: string;
      warehouse: RectangleSpec | FloorPlanSpec;
    }
  | { id: number; type: "scenario"; scenario: string; seeds: number[]; dataBase: string }
  | { id: number; type: "profile-sales"; mapping: Mapping; dayfirst: boolean }
  | { id: number; type: "profile-state"; settings: ProfileReplay };

export type Reply =
  | { id: number; type: "done"; payload: unknown }
  | { id: number; type: "failed"; message: string }
  | { type: "status"; message: string }
  | { type: "progress"; policy: string; done: number; total: number }
  | { type: "scenario-progress"; message: string };
