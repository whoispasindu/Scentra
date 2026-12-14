import { useEffect, useRef } from "react";
import { counted, int, walkingChange } from "../lib/format";
import { label } from "../lib/layout";
import type { Engine, Focus, Layout } from "./engine";
import { DETAIL_CHOICES, setPlayback } from "./playback";
import { moveProgress, WALK_RATE, type OrderEntry, type Segment } from "./script";
import { picksDone } from "./walk";

export interface Moment {
  phase: "wait" | "idle" | "order" | "rush" | "night";
  order: number | null;
  walked: number;
  rushDone: number;
  movesLanded: number;
  movesStarted: number;
  ordersDone: number;
}

function rushDone(segment: Extract<Segment, { kind: "rush" }>, local: number): number {
  const span = segment.to - segment.from;
  return Math.min(span, Math.floor((local / (0.85 * segment.duration)) * span + 1e-9));
}

export function momentOf(engine: Engine, time: number, ready: boolean): Moment {
  const none: Moment = {
    phase: ready ? "idle" : "wait",
    order: null,
    walked: 0,
    rushDone: 0,
    movesLanded: 0,
    movesStarted: 0,
    ordersDone: 0,
  };
  const segment =
    engine.script.segments.find((s) => time < s.start + s.duration) ??
    engine.script.segments[engine.script.segments.length - 1];
  if (!segment) return none;
  const local = Math.min(segment.duration, Math.max(0, time - segment.start));
  if (segment.kind === "order") {
    if (segment.order >= engine.orders.length) return none;
    const order = engine.orders[segment.order];
    const walked = local * WALK_RATE;
    const finished = walked >= Math.max(order.static_m, order.trail_m);
    return {
      ...none,
      phase: "order",
      order: segment.order,
      walked,
      ordersDone: segment.order + (finished ? 1 : 0),
    };
  }
  if (segment.kind === "rush") {
    if (segment.to === segment.from) return none;
    const done = rushDone(segment, local);
    return { ...none, phase: "rush", rushDone: done, ordersDone: segment.from + done };
  }
  const n = engine.moves.length;
  let landed = 0;
  let started = 0;
  for (let i = 0; i < n; i++) {
    const p = moveProgress(segment, local, i);
    if (p > 0) started++;
    if (p >= 1) landed++;
  }
  const isDay = engine.mode === "watch" || engine.mode === "quick" || engine.mode === "frozen";
  return {
    ...none,
    phase: "night",
    movesLanded: landed,
    movesStarted: started,
    ordersDone: isDay ? engine.orders.length : 0,
  };
}

export function panelStatus(engine: Engine, moment: Moment, layout: Layout): string | null {
  if (moment.phase === "order" && moment.order !== null) {
    const order = engine.orders[moment.order];
    const total = layout === "static" ? order.static_m : order.trail_m;
    const walked = Math.min(total, moment.walked);
    if (walked >= total) return `✓ Order ${order.id} done · ${int(total)} m walked`;
    return `Picking order ${order.id} · ${int(walked)} of ${int(total)} m`;
  }
  if (moment.phase === "rush")
    return `Fast-forward · ${moment.ordersDone} of ${engine.orders.length} orders today`;
  if (moment.phase === "night")
    return layout === "static"
      ? "Night · nothing moves in a static layout"
      : `Night · ${moment.movesLanded} of ${engine.moves.length} moves done`;
  return null;
}

function Bar({
  name,
  walked,
  total,
  best,
}: {
  name: string;
  walked: number;
  total: number;
  best: boolean;
}) {
  const shown = Math.min(walked, total);
  const done = shown >= total;
  return (
    <div className={`walk-bar ${best ? "is-best" : ""}`}>
      <div className="walk-bar-head">
        <span>{name}</span>
        <span className="num">
          {done ? "✓ " : ""}
          {int(shown)} / {int(total)} m
        </span>
      </div>
      <div className="walk-bar-track">
        <span style={{ width: `${(100 * shown) / Math.max(1, total)}%` }} />
      </div>
    </div>
  );
}

function PickList({
  engine,
  order,
  index,
  walked,
  items,
}: {
  engine: Engine;
  order: OrderEntry;
  index: number;
  walked: number;
  items: [string, string][] | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const w = engine.w;
  const done = (layout: Layout) => {
    const plan = engine.plan(index, layout);
    const n = picksDone(plan, walked);
    return {
      set: new Set(plan.stops.slice(0, n).map((s) => s.line)),
      last: n ? plan.stops[n - 1].line : -1,
    };
  };
  const inStatic = done("static");
  const inTrail = done("trail");
  const latest = inTrail.last >= 0 ? inTrail.last : inStatic.last;
  useEffect(() => {
    const container = box.current;
    const row = container?.querySelector<HTMLElement>(`[data-line="${latest}"]`);
    if (!container || !row) return;
    const top = row.offsetTop - container.clientHeight / 2;
    container.scrollTo({ top, behavior: "smooth" });
  }, [latest]);
  return (
    <div className="pick-list" ref={box}>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Static slot</th>
            <th>Scentra slot</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item, line) => {
            const name = items?.[item];
            const a = inStatic.set.has(line);
            const b = inTrail.set.has(line);
            return (
              <tr
                key={line}
                data-line={line}
                className={line === inTrail.last || line === inStatic.last ? "is-now" : ""}
              >
                <td title={name ? `${name[0]} · ${name[1]}` : undefined}>
                  {name ? name[1] : `Item ${item}`}
                </td>
                <td className={a ? "is-picked" : ""}>
                  {a ? "✓ " : ""}
                  {label(w, order.static[line])}
                </td>
                <td className={b ? "is-picked" : ""}>
                  {b ? "✓ " : ""}
                  {label(w, order.trail[line])}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function NightList({ engine, moment }: { engine: Engine; moment: Moment }) {
  if (!engine.moves.length)
    return <p className="muted">No moves tonight: no trail beat its rival by enough.</p>;
  return (
    <ol className="night-list">
      {engine.moves.map((move, i) => {
        const state = i < moment.movesLanded ? "is-done" : i < moment.movesStarted ? "is-now" : "";
        return (
          <li key={move.n} className={state}>
            <strong>{move.name}</strong>
            <span className="muted">
              {move.from} → {move.to}
              {move.partner_name ? ` · swaps with ${move.partner_name}` : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default function ReplayHud({
  engine,
  moment,
  items,
  focus,
  setFocus,
  detail,
  budget,
  onFullScreen,
}: {
  engine: Engine;
  moment: Moment;
  items: [string, string][] | null;
  focus: Focus | null;
  setFocus: (focus: Focus | null) => void;
  detail: number;
  budget: number;
  onFullScreen?: () => void;
}) {
  const { orders } = engine;
  const order = moment.order !== null ? orders[moment.order] : null;
  const doneOrders = orders.slice(0, moment.ordersDone);
  const staticSum = doneOrders.reduce((sum, o) => sum + o.static_m, 0);
  const trailSum = doneOrders.reduce((sum, o) => sum + o.trail_m, 0);
  const day = engine.mode === "watch" || engine.mode === "frozen" || engine.mode === "quick";
  const phase =
    moment.phase === "night"
      ? { icon: "☾", text: "Night: moving cartons" }
      : moment.phase === "rush"
        ? { icon: "☀", text: "Day: fast-forwarding the other orders" }
        : moment.phase === "order"
          ? { icon: "☀", text: day ? "Day: picking orders" : "Replaying one order" }
          : moment.phase === "wait"
            ? { icon: "…", text: "Loading the day's orders" }
            : { icon: "⏸", text: "Paused" };
  return (
    <section className="card replay-hud" aria-label="What is happening now" data-tip="3d-replay">
      <div className="replay-head">
        <span className={`replay-phase ${moment.phase === "night" ? "is-night" : ""}`}>
          <span aria-hidden="true">{phase.icon}</span> {phase.text}
          {engine.mode === "frozen" && <em> · paused</em>}
        </span>
        <span className="toolbar-gap" />
        <label className="replay-pick">
          <span className="sr-only">Watch one order</span>
          <select
            value={typeof focus === "number" ? String(focus) : ""}
            onChange={(event) => {
              setPlayback({ playing: false });
              setFocus(event.target.value === "" ? null : Number(event.target.value));
            }}
            disabled={!orders.length}
          >
            <option value="">Watch one order…</option>
            {orders.map((o, i) => (
              <option key={o.id + i} value={i}>
                Order {o.id} · {counted(o.items.length, "line")} ·{" "}
                {walkingChange(o.static_m, o.trail_m)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={`btn ${focus === "night" ? "is-active" : ""}`}
          onClick={() => {
            setPlayback({ playing: false });
            setFocus("night");
          }}
        >
          ☾ Tonight's moves
        </button>
        {onFullScreen && (
          <button type="button" className="btn" onClick={onFullScreen}>
            ⤢ Full screen
          </button>
        )}
      </div>
      <div className="replay-body">
        <div className="replay-now">
          {order && moment.order !== null ? (
            <>
              <div className="replay-order">
                <span className="replay-label">Now picking</span>
                <strong>Order {order.id}</strong>
                <span className="muted">
                  {order.items.length} line{order.items.length === 1 ? "" : "s"}
                  {day ? ` · order ${moment.order + 1} of ${orders.length} today` : ""}
                </span>
              </div>
              <Bar
                name="Static layout"
                walked={moment.walked}
                total={order.static_m}
                best={false}
              />
              <Bar
                name="Scentra"
                walked={moment.walked}
                total={order.trail_m}
                best={order.trail_m < order.static_m}
              />
              <p className="replay-note">
                Both pickers start together and walk at the same speed, shown {WALK_RATE}× faster
                than real walking.
              </p>
            </>
          ) : moment.phase === "rush" ? (
            <div className="replay-order">
              <span className="replay-label">Fast-forward</span>
              <strong>
                {moment.ordersDone} of {orders.length} orders
              </strong>
              <span className="muted">
                Each flash is one pick. Scentra's flashes sit closer to dispatch.
              </span>
            </div>
          ) : moment.phase === "night" ? (
            <div className="replay-order">
              <span className="replay-label">Tonight</span>
              <strong>
                {moment.movesLanded} of {engine.moves.length} moves done
              </strong>
              <span className="muted">
                Orange cartons hold hot items moving toward dispatch; grey ones swap back. Up to{" "}
                {budget} moves a night keeps the work small.
              </span>
            </div>
          ) : (
            <p className="muted">Press play on the timeline, or pick an order to watch.</p>
          )}
          {day && moment.ordersDone > 0 && (
            <dl className="replay-today">
              <dt>Today so far</dt>
              <dd>
                {moment.ordersDone} of {orders.length} orders
              </dd>
              <dt>Walked, static</dt>
              <dd>{int(staticSum)} m</dd>
              <dt>Walked, Scentra</dt>
              <dd>
                {int(trailSum)} m{" "}
                {staticSum > 0 && (
                  <span className="delta">−{Math.round(100 * (1 - trailSum / staticSum))}%</span>
                )}
              </dd>
            </dl>
          )}
          <div className="naming-choice replay-detail">
            <span>Orders walked in full each day</span>
            <span className="seg" role="group" aria-label="Orders walked in full each day">
              {DETAIL_CHOICES.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={detail === n}
                  onClick={() => setPlayback({ detail: n })}
                >
                  {n}
                </button>
              ))}
            </span>
          </div>
        </div>
        <div className="replay-list">
          {order && moment.order !== null ? (
            <PickList
              engine={engine}
              order={order}
              index={moment.order}
              walked={moment.walked}
              items={items}
            />
          ) : moment.phase === "night" ? (
            <NightList engine={engine} moment={moment} />
          ) : (
            <NightList engine={engine} moment={{ ...moment, movesLanded: 0, movesStarted: 0 }} />
          )}
        </div>
      </div>
    </section>
  );
}
