import { useCallback, useEffect, useState } from "react";
import { AnimatedNumber, More } from "../components/Motion";
import {
  AntTrail,
  SceneNight,
  SceneOrders,
  SceneTrail,
  SceneTwin,
  ViewThumb,
} from "../components/Scenes";
import TrailDemo, { type Phase } from "../components/TrailDemo";
import { loadScenarios, type Index, type Scenarios } from "../data";
import { int, monthName, shortDate } from "../lib/format";
import { useInView } from "../lib/motion";
import { TOUR } from "../lib/tour";
import { href, type TabId } from "../route";
import WarehousePicker from "../components/WarehousePicker";
import { activeProfileId, chooseProfile, listProfiles, type Profile } from "../lib/profiles";

const STEPS: { phase: Phase; title: string; text: string }[] = [
  {
    phase: "day",
    title: "Every pick leaves a trail",
    text: "Each order line makes that product's trail stronger.",
  },
  {
    phase: "fade",
    title: "Trails fade every night",
    text: "Old demand fades, so the layout follows what sells now.",
  },
  {
    phase: "move",
    title: "A few moves a night",
    text: "The night crew swaps a handful of busy products closer to dispatch.",
  },
];

function Stats({ index, scenarios }: { index: Index; scenarios: Scenarios | null }) {
  const [ref, seen] = useInView<HTMLDivElement>();
  const t = index.totals;
  const walkCut = 100 * (1 - t.scentra.metres_per_order / t.static.metres_per_order);
  const moveCut = 100 * (1 - t.scentra.moves / t.quarterly.moves);
  const ruled = scenarios?.scenarios.filter((s) => s.passed !== null) ?? [];
  const passed = ruled.filter((s) => s.passed).length;
  const tiles = [
    {
      value: walkCut,
      format: (v: number) => `${Math.round(v)}%`,
      label: "less walking per order",
      detail: `than a static layout: ${t.static.metres_per_order.toFixed(0)} → ${t.scentra.metres_per_order.toFixed(0)} m`,
    },
    {
      value: moveCut,
      format: (v: number) => `${Math.round(v)}%`,
      label: "fewer moves",
      detail: `than a quarterly re-slot: ${int(t.scentra.moves)} vs ${int(t.quarterly.moves)}`,
    },
    {
      value: t.scentra.orders,
      format: (v: number) => int(v),
      label: "real orders replayed",
      detail: `${shortDate(index.dates[0])} – ${shortDate(index.dates[index.dates.length - 1])}`,
    },
    {
      value: passed,
      format: (v: number) => `${Math.round(v)} of ${ruled.length || "…"}`,
      label: "tests pass",
      detail: "re-run any of them in your browser",
    },
  ];
  return (
    <div ref={ref} className="stats">
      {tiles.map((tile, i) => (
        <div key={tile.label} className="stat reveal" style={{ animationDelay: `${i * 80}ms` }}>
          <div className="stat-value">
            <AnimatedNumber value={tile.value} format={tile.format} active={seen} duration={1200} />
          </div>
          <div className="stat-label">{tile.label}</div>
          <div className="stat-detail">{tile.detail}</div>
        </div>
      ))}
    </div>
  );
}

function Comparison({ index }: { index: Index }) {
  const [ref, seen] = useInView<HTMLDivElement>(0.3);
  const t = index.totals;
  const rows = [
    { key: "static", name: "Static layout", sub: "set once, never moves", ...t.static },
    {
      key: "quarterly",
      name: "Quarterly re-slot",
      sub: "big re-shuffle 4× a year",
      ...t.quarterly,
    },
    {
      key: "scentra",
      name: "Scentra",
      sub: `≤ ${index.params.budget} moves a night`,
      ...t.scentra,
    },
  ];
  const maxWalk = Math.max(...rows.map((r) => r.metres_per_order));
  const maxMoves = Math.max(...rows.map((r) => r.moves));
  const months = index.monthly;
  const values = months.flatMap((m) => [m.static, m.quarterly, m.scentra]);
  const lo = Math.floor(Math.min(...values) / 50) * 50;
  const hi = Math.ceil(Math.max(...values) / 50) * 50;
  const x = (i: number) => 40 + (i * 470) / (months.length - 1);
  const y = (v: number) => 178 - ((v - lo) / (hi - lo)) * 160;
  const path = (key: "static" | "quarterly" | "scentra") =>
    months.map((m, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(m[key]).toFixed(1)}`).join("");
  return (
    <div ref={ref} className={`compare ${seen ? "is-seen" : ""}`}>
      <div className="compare-bars">
        <div className="compare-head">
          <span />
          <span>Walking per order</span>
          <span>Moves in the year</span>
        </div>
        {rows.map((r, i) => (
          <div key={r.key} className={`compare-row ${r.key === "scentra" ? "is-us" : ""}`}>
            <div>
              <strong>{r.name}</strong>
              <span className="muted">{r.sub}</span>
            </div>
            <div className="bar-cell">
              <span
                className="bar-fill"
                style={{
                  width: seen ? `${(100 * r.metres_per_order) / maxWalk}%` : 0,
                  transitionDelay: `${i * 120}ms`,
                }}
              />
              <span className="bar-text">
                <AnimatedNumber value={r.metres_per_order} active={seen} />
                &nbsp;m
              </span>
            </div>
            <div className="bar-cell">
              <span
                className="bar-fill bar-moves"
                style={{
                  width: seen ? `${Math.max(1, (100 * r.moves) / maxMoves)}%` : 0,
                  transitionDelay: `${300 + i * 120}ms`,
                }}
              />
              <span className="bar-text">
                <AnimatedNumber value={r.moves} active={seen} />
              </span>
            </div>
          </div>
        ))}
      </div>
      <figure className="compare-chart">
        <figcaption>Walking per order, month by month</figcaption>
        <svg
          viewBox="0 0 520 206"
          role="img"
          aria-label="Monthly walking per order for the three layouts over the test year"
        >
          {[lo, (lo + hi) / 2, hi].map((v) => (
            <g key={v}>
              <line x1="40" x2="510" y1={y(v)} y2={y(v)} stroke="#ecebe7" />
              <text x="32" y={y(v) + 4} fontSize="11" fill="#6b6e75" textAnchor="end">
                {v}
              </text>
            </g>
          ))}
          <path d={path("static")} className="draw" pathLength={1} stroke="#8a8d94" />
          <path d={path("quarterly")} className="draw draw-2" pathLength={1} stroke="#b9b8b2" />
          <path
            d={path("scentra")}
            className="draw draw-3 draw-us"
            pathLength={1}
            stroke="var(--accent)"
          />
          {months.map((m, i) =>
            i % 2 === 0 ? (
              <text key={m.month} x={x(i)} y="200" fontSize="11" fill="#6b6e75" textAnchor="middle">
                {monthName(m.month)}
              </text>
            ) : null,
          )}
        </svg>
        <div className="chart-key">
          <span>
            <i style={{ background: "var(--accent)" }} />
            Scentra
          </span>
          <span>
            <i style={{ background: "#b9b8b2" }} />
            Quarterly
          </span>
          <span>
            <i style={{ background: "#8a8d94" }} />
            Static
          </span>
        </div>
      </figure>
    </div>
  );
}

const STORY = [
  {
    scene: <SceneOrders />,
    when: "Day",
    title: "Orders arrive",
    text: "Pickers walk the aisles to fill each order.",
  },
  {
    scene: <SceneTrail />,
    when: "Day",
    title: "Trails build up",
    text: "Every pick makes that product's trail stronger.",
  },
  {
    scene: <SceneNight />,
    when: "Night",
    title: "A few smart moves",
    text: "Busy products swap places with quiet ones nearer dispatch.",
  },
  {
    scene: <SceneTwin />,
    when: "Always",
    title: "The twin keeps score",
    text: "Real orders are replayed to measure the walking saved.",
  },
];

function Story() {
  const [ref, seen] = useInView<HTMLDivElement>(0.2);
  return (
    <div ref={ref} className={`story ${seen ? "is-seen" : ""}`}>
      {STORY.map((s, i) => (
        <article key={s.title} className="story-card" style={{ transitionDelay: `${i * 120}ms` }}>
          {s.scene}
          <div className="story-text">
            <span className={`story-when ${s.when === "Night" ? "is-night" : ""}`}>
              {i + 1} · {s.when}
            </span>
            <strong>{s.title}</strong>
            <span>{s.text}</span>
          </div>
        </article>
      ))}
    </div>
  );
}

const ANTS = [
  ["Ants leave scent", "Picks leave a trail"],
  ["Scent evaporates", "Trails fade by ρ each night"],
  ["Ants follow strong trails", "Swap only past a threshold θ"],
  ["Few workers", "At most K moves a night"],
];

export default function HomePage({ index, go }: { index: Index; go: (tab: TabId) => void }) {
  const [phase, setPhase] = useState<Phase>("day");
  const [paused, setPaused] = useState(false);
  const [scenarios, setScenarios] = useState<Scenarios | null>(null);
  const [saved, setSaved] = useState<Profile[]>([]);
  useEffect(() => {
    loadScenarios().then(setScenarios, () => setScenarios(null));
    listProfiles().then(setSaved, () => setSaved([]));
  }, []);
  const onPhase = useCallback((p: Phase) => setPhase(p), []);
  const link = (tab: TabId) => ({
    href: href({ tab, day: null }),
    onClick: (event: React.MouseEvent) => {
      event.preventDefault();
      go(tab);
      window.scrollTo({ top: 0 });
    },
  });
  const p = index.params;
  return (
    <main className="main home">
      {saved.length > 0 && (
        <section className="card home-picker" aria-labelledby="home-pick">
          <div>
            <h2 id="home-pick">Your warehouses</h2>
            <p className="sub" style={{ margin: "4px 0 0" }}>
              Pick the warehouse to work on today: add its sales and get tonight's moves.
            </p>
          </div>
          <WarehousePicker
            profiles={saved}
            activeId={activeProfileId()}
            base={index.warehouse}
            onOpen={(id) => {
              chooseProfile(id);
              go("warehouse");
              window.scrollTo({ top: 0 });
            }}
            onAdd={() => {
              go("run");
              window.scrollTo({ top: 0 });
            }}
          />
        </section>
      )}
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Self-healing warehouse slotting</span>
          <h1>
            Busy products find their own way <span className="hl">to the front</span>.
          </h1>
          <p className="lead">
            Like ants following a scent trail, Scentra watches every pick and makes a few small
            moves each night, so pickers walk less.
          </p>
          <div className="hero-actions">
            <a className="btn btn-primary btn-large btn-glow" data-tip="hero-run" {...link("run")}>
              Get started →
            </a>
            <a className="btn btn-large" {...link("3d")}>
              See it in 3D
            </a>
          </div>
          <ol className="how" aria-label="How it works">
            {STEPS.map((s, i) => (
              <li key={s.phase} className={phase === s.phase ? "is-active" : ""}>
                <span className="how-num">{i + 1}</span>
                <span>
                  <strong>{s.title}</strong>
                  <span className="how-text">{s.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="hero-stage card" data-tip="demo">
          <TrailDemo onPhase={onPhase} paused={paused} />
          <button
            type="button"
            className="stage-pause"
            onClick={() => setPaused(!paused)}
            aria-label={paused ? "Play the animation" : "Pause the animation"}
          >
            {paused ? "▶" : "❚❚"}
          </button>
        </div>
      </section>

      <section className="home-section">
        <div className="section-head">
          <h2>A day and a night with Scentra</h2>
          <span className="muted">Illustration</span>
        </div>
        <Story />
      </section>

      <section className="home-section">
        <div className="section-head">
          <h2>What it does on real orders</h2>
          <span className="chip chip-warn">Simulated on real orders, not measured savings</span>
        </div>
        <Stats index={index} scenarios={scenarios} />
      </section>

      <section className="home-section card">
        <div className="section-head">
          <h2>Three ways to run the same warehouse</h2>
          <span className="muted">Same orders, same routing, one test year</span>
        </div>
        <Comparison index={index} />
        <More summary="How this was measured">
          A digital twin replays every real order of the test year (
          {int(index.totals.static.orders)} orders, UCI Online Retail II) on each layout and
          measures the S-shape picking route. Settings were tuned on the year before only (K{" "}
          {p.budget}, ρ {p.rho}, θ {p.theta}). Walking speed {index.walking_speed_mps} m/s and{" "}
          {index.minutes_per_move} minutes per move are assumptions. Every number here comes from
          the Python engine in this repository.
        </More>
      </section>

      <section className="home-section">
        <div className="section-head">
          <h2>Borrowed from ants</h2>
        </div>
        <div className="ant-stage card">
          <AntTrail />
        </div>
        <div className="ants">
          {ANTS.map(([nature, scentra], i) => (
            <div key={nature} className="ant reveal" style={{ animationDelay: `${i * 70}ms` }}>
              <span className="ant-nature">{nature}</span>
              <span className="ant-arrow" aria-hidden="true">
                →
              </span>
              <strong>{scentra}</strong>
            </div>
          ))}
        </div>
        <More summary="Where the analogy breaks">
          Ants move for free; cartons do not. Every move costs a person's time, so Scentra caps the
          moves per night (K) and the digital twin checks that walking saved outweighs the moving.
        </More>
      </section>

      <section className="home-section">
        <div className="section-head">
          <h2>Explore the prototype</h2>
          <span className="muted">Six short stops, about five minutes</span>
        </div>
        <div className="explore">
          {TOUR.map((step, i) => (
            <a key={step.tab} className="explore-card" {...link(step.tab)}>
              <span className="explore-thumb">
                <ViewThumb tab={step.tab} />
              </span>
              <span className="explore-num">{i + 1}</span>
              <strong>{step.title}</strong>
              <span className="muted">{step.why}</span>
              <span className="explore-go" aria-hidden="true">
                →
              </span>
            </a>
          ))}
        </div>
      </section>

      <footer className="home-foot">
        Orders: UCI Online Retail II (CC BY 4.0). Everything runs in your browser; your files are
        never uploaded.
      </footer>
    </main>
  );
}
