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
  warehouse: {
    aisles: number;
    bays: number;
    levels: number;
    sides: number;
    aisle_pitch: number;
    bay_width: number;
    dispatch: "left" | "centre" | "right";
  };
  params: { rho: number; theta: number; budget: number; retarget: boolean };
  split: string | null;
  seed: number;
  minutes_per_move: number;
  stress: { extra_orders: number; scan_loss: number; block_days: number };
}

export interface PolicySummary {
  policy: "static" | "quarterly" | "scentra";
  metres_per_order: number;
  walking_saved_pct: number;
  moves: number;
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

export interface RunResult {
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
  | { id: number; type: "scenario"; scenario: string; seeds: number[]; dataBase: string };

export type Reply =
  | { id: number; type: "done"; payload: unknown }
  | { id: number; type: "failed"; message: string }
  | { type: "status"; message: string }
  | { type: "progress"; policy: string; done: number; total: number }
  | { type: "scenario-progress"; message: string };
