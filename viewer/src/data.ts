import type { DayOrders } from "./replay/script";

export interface WarehouseMeta {
  aisles: number;
  bays: number;
  levels: number;
  sides: number;
  aisle_pitch: number;
  bay_width: number;
  cross_aisle: number;
  depot_offset: number;
  dispatch: "left" | "centre" | "right";
}

export interface PlannerMeta {
  rho: number;
  theta: number;
  budget: number;
  retarget: boolean;
  tuned_on: string;
}

export interface WhatIfCell {
  rho: number;
  theta: number;
  K: number;
  walk_m: number;
  moves: number;
  saved_h: number;
}

export interface WhatIf {
  seeds: number[];
  retarget: boolean;
  static_walk_m: number;
  quarterly: { walk_m: number; moves: number; saved_h: number };
  lines_per_day: number;
  grid: WhatIfCell[];
}

export interface Index {
  source: string;
  warehouse: WarehouseMeta;
  bin_edges: number[];
  seed: number;
  params: PlannerMeta;
  minutes_per_move: number;
  walking_speed_mps: number;
  dates: string[];
  monthly: { month: string; static: number; scentra: number; quarterly: number }[];
  totals: Record<
    "static" | "quarterly" | "scentra",
    { metres_per_order: number; moves: number; orders: number }
  >;
  whatif: WhatIf;
}

export interface Move {
  n: number;
  sku: string;
  name: string;
  trail: number;
  from: string;
  to: string;
  from_slot: number;
  to_slot: number;
  partner_sku: string | null;
  partner_name: string | null;
  partner_trail: number | null;
  cost: number;
}

export interface RouteView {
  metres: number;
  aisles: number;
  path: [number, number][];
  picks: [number, number][];
}

export interface Day {
  date: string;
  orders: number;
  static_bins: string;
  trail_bins: string;
  kpi: {
    static_today: number;
    trail_today: number;
    static_mtd: number;
    trail_mtd: number;
    moves_tonight: number;
    moves_ytd: number;
    saved_hours_ytd: number;
    net_hours_ytd: number;
  };
  moves: Move[];
  route_order: {
    id: string;
    lines: number;
    day_saving_pct: number;
    static: RouteView;
    trail: RouteView;
  };
}

export interface Scenario {
  id: string;
  type: "normal" | "stress" | "exception" | "safety" | "tuning" | "method";
  title: string;
  synthetic: boolean;
  passed: boolean | null;
  input: string;
  baseline: string;
  result: string;
  metric: string;
  limits: string;
  headline: string;
  headline_note: string;
}

export interface Scenarios {
  seeds: number[];
  minutes_per_move: number;
  planner: { rho: number; theta: number; budget: number; retarget: boolean };
  scenarios: Scenario[];
}

const cache = new Map<string, Promise<unknown>>();

export function dataUrl(path: string): string {
  return `${import.meta.env.BASE_URL}data/${path}`;
}

function getJson<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    cache.set(
      path,
      fetch(dataUrl(path)).then((response) => {
        if (!response.ok) throw new Error(`${path}: ${response.status}`);
        return response.json();
      }),
    );
  }
  return cache.get(path) as Promise<T>;
}

export const loadIndex = () => getJson<Index>("index.json");
export const loadDay = (date: string) => getJson<Day>(`days/${date}.json`);
export const loadScenarios = () => getJson<Scenarios>("scenarios.json");
export const loadOrders = (date: string) => getJson<DayOrders>(`orders/${date}.json`);
export const loadItems = () => getJson<[string, string][]>("orders/items.json");
