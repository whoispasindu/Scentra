import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadOrders, type Day, type Move, type WarehouseMeta } from "../data";
import { getPlayback, subscribePlayback, type Speed } from "./playback";
import {
  EMPTY_SCRIPT,
  locate,
  nightScript,
  orderScript,
  quickScript,
  watchScript,
  type OrderEntry,
  type Script,
  type Segment,
} from "./script";
import { planWalk, type WalkPlan } from "./walk";

export type Layout = "static" | "trail";
export type Focus = number | "night";
export type Mode = "watch" | "quick" | "none" | "focus" | "night" | "frozen";

export interface Engine {
  w: WarehouseMeta;
  date: string;
  mode: Mode;
  script: Script;
  orders: OrderEntry[];
  moves: Move[];
  time: () => number;
  locate: () => { segment: Segment; local: number } | null;
  plan: (order: number, layout: Layout) => WalkPlan;
}

const QUICK_SECONDS = 0.9;

interface Clock {
  key: string;
  base: number;
  anchor: number | null;
}

export function useReplay({
  w,
  day,
  playing,
  speed,
  detail,
  onNextDay,
}: {
  w: WarehouseMeta;
  day: Day;
  playing: boolean;
  speed: Speed;
  detail: number;
  onNextDay: () => void;
}) {
  const date = day.date;
  const [listed, setListed] = useState<{ date: string; orders: OrderEntry[] } | null>(null);
  const [focus, setFocusState] = useState<{ date: string; focus: Focus } | null>(null);
  const [frozen, setFrozen] = useState<{ date: string; time: number } | null>(null);
  const [time, setTime] = useState(0);
  const clock = useRef<Clock>({ key: "", base: 0, anchor: null });
  const fired = useRef("");
  const needOrders = !playing || speed === "watch" || speed === 1;

  useEffect(() => {
    if (!needOrders) return;
    let active = true;
    loadOrders(date).then(
      (found) => active && setListed({ date, orders: found.orders }),
      () => active && setListed({ date, orders: [] }),
    );
    return () => {
      active = false;
    };
  }, [date, needOrders]);

  const orders = useMemo(() => (listed?.date === date ? listed.orders : null), [listed, date]);
  const representative = useMemo(
    () => Math.max(0, orders?.findIndex((o) => o.id === day.route_order.id) ?? 0),
    [orders, day.route_order.id],
  );
  const chosen = focus?.date === date ? focus.focus : null;

  let mode: Mode;
  if (playing) mode = speed === "watch" ? "watch" : speed === 1 ? "quick" : "none";
  else if (frozen?.date === date) mode = "frozen";
  else if (chosen === "night") mode = "night";
  else mode = "focus";
  const focusOrder = typeof chosen === "number" ? chosen : representative;

  const script = useMemo(() => {
    const moves = day.moves.length;
    if (mode === "none") return EMPTY_SCRIPT;
    if (mode === "night") return nightScript(moves);
    if (mode === "quick") return quickScript(orders ?? [], moves, QUICK_SECONDS);
    if (!orders) return EMPTY_SCRIPT;
    if (mode === "focus")
      return orders.length ? orderScript(orders[focusOrder], focusOrder) : EMPTY_SCRIPT;
    return watchScript(orders, moves, detail);
  }, [mode, orders, day.moves.length, focusOrder, detail]);

  const key =
    mode === "quick"
      ? `${date}|quick`
      : `${date}|${mode === "frozen" ? "watch" : mode}|${orders ? "ready" : "wait"}|${focusOrder}|${detail}`;
  const running = mode !== "frozen" && mode !== "none";

  const readTime = useCallback((): number => {
    const c = clock.current;
    const raw = c.anchor === null ? c.base : c.base + (performance.now() - c.anchor) / 1000;
    if (script.loop && script.total > 0) return raw % script.total;
    return Math.min(raw, script.total);
  }, [script]);

  useEffect(() => {
    const c = clock.current;
    if (c.key !== key) {
      const resume = mode === "watch" && frozen?.date === date ? frozen.time : 0;
      clock.current = { key, base: resume, anchor: running ? performance.now() : null };
      return;
    }
    if (running && c.anchor === null) clock.current = { ...c, anchor: performance.now() };
    if (!running && c.anchor !== null)
      clock.current = { ...c, base: c.base + (performance.now() - c.anchor) / 1000, anchor: null };
  }, [key, running, mode, frozen, date]);

  useEffect(
    () =>
      subscribePlayback((previous, next) => {
        if (previous.playing && !next.playing && previous.speed === "watch")
          setFrozen({ date: clock.current.key.split("|")[0], time: readTime() });
        if (!previous.playing && next.playing) {
          fired.current = "";
          setFocusState(null);
        }
      }),
    [readTime],
  );

  useEffect(() => {
    let frame = 0;
    let last = 0;
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      const t = readTime();
      if (now - last > 80) {
        last = now;
        setTime(t);
      }
      const playback = getPlayback();
      if (
        mode === "watch" &&
        playback.playing &&
        orders &&
        script.total > 0 &&
        t >= script.total &&
        fired.current !== key
      ) {
        fired.current = key;
        onNextDay();
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [readTime, mode, orders, script, key, onNextDay]);

  const engine = useMemo<Engine>(() => {
    const plans = new Map<string, WalkPlan>();
    const list = orders ?? [];
    return {
      w,
      date,
      mode,
      script,
      orders: list,
      moves: day.moves,
      time: readTime,
      locate: () => locate(script, readTime()),
      plan: (order, layout) => {
        const id = `${order}:${layout}`;
        let plan = plans.get(id);
        if (!plan) {
          plan = planWalk(w, list[order][layout]);
          plans.set(id, plan);
        }
        return plan;
      },
    };
  }, [w, date, mode, script, orders, day.moves, readTime]);

  const setFocus = useCallback(
    (next: Focus | null) => {
      setFrozen(null);
      setFocusState(next === null ? null : { date, focus: next });
    },
    [date],
  );

  return {
    engine,
    time: Math.min(time, script.total),
    ready: orders !== null,
    focus: mode === "focus" ? focusOrder : mode === "night" ? ("night" as const) : null,
    setFocus,
  };
}
