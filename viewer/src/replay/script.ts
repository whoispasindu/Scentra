export interface OrderEntry {
  id: string;
  static_m: number;
  trail_m: number;
  items: number[];
  static: number[];
  trail: number[];
}

export interface DayOrders {
  date: string;
  orders: OrderEntry[];
}

export type Segment =
  | { kind: "order"; order: number; start: number; duration: number }
  | { kind: "rush"; from: number; to: number; start: number; duration: number; glow: number }
  | { kind: "night"; start: number; duration: number; stagger: number; flight: number };

type Part = Segment extends infer S ? (S extends Segment ? Omit<S, "start"> : never) : never;
type NightPart = Extract<Part, { kind: "night" }>;

export interface Script {
  segments: Segment[];
  total: number;
  loop: boolean;
}

export const WALK_RATE = 100;
export const PICK_HOLD = 0.9;
export const EMPTY_SCRIPT: Script = { segments: [], total: 0, loop: false };

export function walkSeconds(order: OrderEntry): number {
  return Math.max(order.static_m, order.trail_m) / WALK_RATE + PICK_HOLD;
}

function night(moves: number, quick: boolean): NightPart {
  if (quick) {
    const stagger = moves > 1 ? 0.1 / (moves - 1) : 0;
    return { kind: "night", duration: 0.34, stagger, flight: 0.22 };
  }
  const flight = 1.1;
  const stagger = 0.45;
  const duration = moves ? stagger * (moves - 1) + flight + 0.9 : 1.6;
  return { kind: "night", duration, stagger, flight };
}

function sequence(parts: Part[], loop = false): Script {
  let start = 0;
  const segments = parts.map((part) => {
    const segment = { ...part, start } as Segment;
    start += part.duration;
    return segment;
  });
  return { segments, total: start, loop };
}

export function watchScript(orders: OrderEntry[], moves: number, detail: number): Script {
  const shown = Math.min(detail, orders.length);
  const parts: Part[] = [];
  for (let i = 0; i < shown; i++)
    parts.push({ kind: "order", order: i, duration: walkSeconds(orders[i]) });
  if (shown < orders.length)
    parts.push({
      kind: "rush",
      from: shown,
      to: orders.length,
      duration: Math.min(3.2, 1.2 + 0.04 * (orders.length - shown)),
      glow: 0.55,
    });
  parts.push(night(moves, false));
  return sequence(parts);
}

export function quickScript(orders: OrderEntry[], moves: number, seconds: number): Script {
  const parts: Part[] = [];
  if (orders.length)
    parts.push({ kind: "rush", from: 0, to: orders.length, duration: 0.62, glow: 0.22 });
  parts.push(night(moves, true));
  const script = sequence(parts);
  const scale = seconds / script.total;
  return {
    loop: false,
    total: seconds,
    segments: script.segments.map((s) => {
      const scaled = { ...s, start: s.start * scale, duration: s.duration * scale };
      if (scaled.kind === "rush") scaled.glow *= scale;
      if (scaled.kind === "night") {
        scaled.flight *= scale;
        scaled.stagger *= scale;
      }
      return scaled;
    }),
  };
}

export function orderScript(order: OrderEntry, index: number): Script {
  return sequence([{ kind: "order", order: index, duration: walkSeconds(order) + 0.8 }], true);
}

export function nightScript(moves: number): Script {
  const segment = night(moves, false);
  return sequence([{ ...segment, duration: segment.duration + 0.6 }], true);
}

export function locate(script: Script, time: number): { segment: Segment; local: number } | null {
  for (const segment of script.segments)
    if (time < segment.start + segment.duration) return { segment, local: time - segment.start };
  const last = script.segments[script.segments.length - 1];
  return last ? { segment: last, local: last.duration } : null;
}

export function rushTimes(
  orders: OrderEntry[],
  from: number,
  to: number,
  duration: number,
): number[] {
  const span = Math.max(1, to - from);
  return orders.slice(from, to).map((_, k) => (0.85 * duration * k) / span);
}

export function moveProgress(
  segment: Extract<Segment, { kind: "night" }>,
  local: number,
  n: number,
): number {
  return Math.max(0, Math.min(1, (local - n * segment.stagger) / segment.flight));
}
