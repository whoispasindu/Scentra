import { useEffect, useRef, useState } from "react";
import { RAMP } from "../lib/layout";
import {
  createToy,
  deposit,
  drawPicks,
  evaporate,
  expectedWalk,
  GEOMETRY as G,
  heal,
  popularity,
  rng,
  SLOTS,
  TOY,
  type Rng,
  type Toy,
} from "../lib/toy";

export type Phase = "day" | "fade" | "move";

interface Trip {
  id: number;
  slot: number;
}

interface View {
  toy: Toy;
  day: number;
  phase: Phase;
  trips: Trip[];
  flashes: Trip[];
  moving: number[];
  swaps: number;
  walk: number[];
  trend: boolean;
}

const LEVELS = [0.3, 0.9, 1.8, 3.2, 5];

function colour(tau: number): string {
  const i = LEVELS.findIndex((level) => tau < level);
  return RAMP[i === -1 ? RAMP.length - 1 : i];
}

function warmed(random: Rng): Toy {
  let toy = createToy(random);
  for (let d = 0; d < 3; d++) {
    for (const p of drawPicks(toy, random)) toy = deposit(toy, p);
    toy = evaporate(toy);
  }
  return toy;
}

function fresh(seed: number): { random: Rng; view: View } {
  const random = rng(seed);
  const toy = warmed(random);
  return {
    random,
    view: {
      toy,
      day: 0,
      phase: "day",
      trips: [],
      flashes: [],
      moving: [],
      swaps: 0,
      walk: [expectedWalk(toy)],
      trend: false,
    },
  };
}

function Sparkline({ walk }: { walk: number[] }) {
  const max = Math.max(...walk, walk[0] * 1.05);
  const min = Math.min(...walk, walk[0] * 0.6);
  const span = max - min || 1;
  const x = (i: number) => 4 + (i * 132) / Math.max(1, TOY.restartAfter);
  const y = (v: number) => 6 + ((max - v) / span) * 30;
  const d = walk.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  return (
    <svg width="140" height="42" viewBox="0 0 140 42" aria-hidden="true">
      <line
        x1="4"
        x2="136"
        y1={y(walk[0])}
        y2={y(walk[0])}
        stroke="#c9c8c2"
        strokeDasharray="3 3"
      />
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
      <circle cx={x(walk.length - 1)} cy={y(walk[walk.length - 1])} r="3" fill="var(--accent)" />
    </svg>
  );
}

export default function TrailDemo({
  onPhase,
  paused,
}: {
  onPhase?: (phase: Phase) => void;
  paused: boolean;
}) {
  const [initial] = useState(() => fresh(11));
  const model = useRef(initial);
  const [view, setView] = useState<View>(initial.view);
  const pausedRef = useRef(paused);
  const phaseRef = useRef(onPhase);

  useEffect(() => {
    pausedRef.current = paused;
    phaseRef.current = onPhase;
  }, [paused, onPhase]);

  useEffect(() => {
    const timers = new Set<number>();
    let nextId = 1;
    const after = (ms: number, fn: () => void) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };
    const update = (fn: (v: View) => View) => {
      model.current.view = fn(model.current.view);
      setView(model.current.view);
    };
    const setPhase = (phase: Phase) => {
      update((v) => ({ ...v, phase }));
      phaseRef.current?.(phase);
    };

    const cycle = () => {
      if (pausedRef.current || document.hidden) {
        after(400, cycle);
        return;
      }
      const { random } = model.current;
      if (model.current.view.day >= TOY.restartAfter) {
        model.current = fresh(Math.floor(random() * 1e9));
        setView(model.current.view);
      }
      update((v) => ({ ...v, day: v.day + 1, moving: [], trend: false }));
      setPhase("day");
      const picks = drawPicks(model.current.view.toy, random);
      picks.forEach((product, i) => {
        const id = nextId++;
        const slot = model.current.view.toy.slotOf[product];
        after(i * 290, () => update((v) => ({ ...v, trips: [...v.trips, { id, slot }] })));
        after(i * 290 + 640, () =>
          update((v) => ({
            ...v,
            toy: deposit(v.toy, product),
            flashes: [...v.flashes, { id, slot: v.toy.slotOf[product] }],
          })),
        );
        after(i * 290 + 1300, () =>
          update((v) => ({
            ...v,
            trips: v.trips.filter((t) => t.id !== id),
            flashes: v.flashes.filter((t) => t.id !== id),
          })),
        );
      });
      after(3000, () => {
        setPhase("fade");
        update((v) => ({ ...v, toy: evaporate(v.toy) }));
      });
      after(4000, () => {
        setPhase("move");
        update((v) => {
          const { toy, swaps } = heal(v.toy);
          return {
            ...v,
            toy,
            swaps: swaps.length,
            moving: swaps.flat(),
            walk: [...v.walk, expectedWalk(toy)],
          };
        });
      });
      after(5600, () => {
        if (model.current.view.day % TOY.trendEvery === 0) {
          update((v) => ({
            ...v,
            trend: true,
            toy: { ...v.toy, weights: popularity(model.current.random) },
          }));
        }
        cycle();
      });
    };
    after(500, cycle);
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, []);

  const night = view.phase !== "day";
  const label =
    view.phase === "day"
      ? `Day ${view.day} · picking`
      : view.phase === "fade"
        ? "Night · trails fade"
        : `Night · ${view.swaps} ${view.swaps === 1 ? "move" : "moves"}`;
  return (
    <figure className="trail-demo">
      <div className="trail-demo-top">
        <span className={`phase-pill ${night ? "phase-night" : ""}`}>
          <span className="phase-icon" aria-hidden="true">
            {night ? "☾" : "☀"}
          </span>
          {label}
        </span>
        {view.trend && <span className="trend-toast">New best-sellers: the layout re-heals</span>}
      </div>
      <svg
        viewBox={`0 0 ${G.width} ${G.height}`}
        role="img"
        aria-label="Animated illustration: pickers walk from dispatch to products, picked products glow brighter, glows fade at night and a few busy products swap closer to dispatch"
      >
        <rect x="0" y="0" width={G.width} height={G.height} rx="12" fill="var(--floor)" />
        <rect
          x="0"
          y="0"
          width={G.width}
          height={G.height}
          rx="12"
          fill="#0b1b33"
          className="night-overlay"
          style={{ opacity: night ? 0.2 : 0 }}
        />
        <line
          x1="20"
          x2={G.width - 20}
          y1={G.walkY}
          y2={G.walkY}
          stroke="#dcdbd5"
          strokeWidth="2"
          strokeDasharray="4 5"
        />
        {SLOTS.map((s, i) => (
          <rect
            key={i}
            x={s.x - G.slotWidth / 2 - 1}
            y={s.y - G.slotHeight / 2 - 1}
            width={G.slotWidth + 2}
            height={G.slotHeight + 2}
            rx="5"
            fill="#ffffff"
            stroke="#e1e0da"
          />
        ))}
        {view.toy.slotOf.map((slot, p) => {
          const s = SLOTS[slot];
          const moving = view.moving.includes(p);
          return (
            <g
              key={p}
              className={`toy-product${moving ? " toy-moving" : ""}`}
              style={{ transform: `translate(${s.x}px, ${s.y}px)` }}
            >
              <rect
                x={-G.slotWidth / 2 + 2}
                y={-G.slotHeight / 2 + 2}
                width={G.slotWidth - 4}
                height={G.slotHeight - 4}
                rx="4"
                fill={colour(view.toy.tau[p])}
              />
            </g>
          );
        })}
        {view.flashes.map((f) => (
          <circle
            key={f.id}
            className="toy-flash"
            cx={SLOTS[f.slot].x}
            cy={SLOTS[f.slot].y}
            r="14"
            fill="none"
            stroke="var(--route)"
            strokeWidth="2"
          />
        ))}
        {view.trips.map((t) => {
          const s = SLOTS[t.slot];
          return (
            <circle
              key={t.id}
              className="toy-trip"
              r="4.5"
              fill="var(--route)"
              stroke="#ffffff"
              strokeWidth="1.5"
              style={
                {
                  "--dx": `${G.dispatchX}px`,
                  "--dy": `${G.dispatchY - 12}px`,
                  "--ax": `${s.aisleX}px`,
                  "--wy": `${G.walkY}px`,
                  "--sy": `${s.y}px`,
                } as React.CSSProperties
              }
            />
          );
        })}
        <rect
          x={G.dispatchX - 46}
          y={G.dispatchY - 6}
          width="92"
          height="24"
          rx="6"
          fill="var(--ink)"
        />
        <text
          x={G.dispatchX}
          y={G.dispatchY + 10}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="700"
          letterSpacing="0.08em"
          fill="#ffffff"
        >
          DISPATCH
        </text>
      </svg>
      <figcaption className="trail-demo-foot">
        <span className="legend-inline">
          <span className="ramp-mini" aria-hidden="true">
            {RAMP.map((c) => (
              <i key={c} style={{ background: c }} />
            ))}
          </span>
          quiet → busy
        </span>
        <span className="legend-inline">
          <span className="dot-route" aria-hidden="true" />
          picker
        </span>
        <span className="legend-inline walk-legend">
          <Sparkline walk={view.walk} />
          walking per pick
        </span>
        <span className="muted">Toy model, for illustration</span>
      </figcaption>
    </figure>
  );
}
