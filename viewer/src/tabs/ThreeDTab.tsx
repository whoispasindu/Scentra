import { OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { RampLegend } from "../components/Legend";
import { AnimatedNumber, More } from "../components/Motion";
import Timeline from "../components/Timeline";
import { loadItems, type Index, type WarehouseMeta } from "../data";
import { int, longDate, monthName, signed } from "../lib/format";
import { binRange, label } from "../lib/layout";
import { useReplay, type Engine, type Layout } from "../replay/engine";
import ReplayHud, { momentOf, panelStatus, type Moment } from "../replay/Hud";
import { usePlayback } from "../replay/playback";
import { DispatchTag, Floor, NightLayer, Racks, RushLayer, WalkLayer } from "../replay/Scene";
import { useDay } from "../useDay";

interface Hover {
  slot: number;
  x: number;
  y: number;
}

function sceneScale(w: WarehouseMeta): number {
  return Math.max((w.aisles * w.aisle_pitch) / 80, (w.bays * w.bay_width) / 36, 0.4);
}

const WIDE_ASPECT = 2.6;
const PANEL_HEIGHT = 392;

function useSize(): [React.RefObject<HTMLElement | null>, { width: number; height: number }] {
  const ref = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({
        width: Math.round(entry.contentRect.width),
        height: Math.round(entry.contentRect.height),
      }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

interface PanelProps {
  tip?: string;
  title: string;
  subtitle: string;
  metric: number;
  delta?: string;
  w: WarehouseMeta;
  bins: string;
  edges: number[];
  month: string;
  engine: Engine;
  layout: Layout;
  status: string | null;
  fade: number;
  fill?: boolean;
  onExpand?: () => void;
}

function Panel({
  title,
  subtitle,
  metric,
  delta,
  w,
  bins,
  edges,
  month,
  tip,
  engine,
  layout,
  status,
  fade,
  fill = false,
  onExpand,
}: PanelProps) {
  const controls = useRef<OrbitControlsImpl>(null);
  const tag = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [panel, size] = useSize();
  const height = fill ? size.height || PANEL_HEIGHT : PANEL_HEIGHT;
  const aspect = size.width > 0 ? size.width / height : WIDE_ASPECT;
  const pull = fill
    ? Math.round(10 * Math.max(1.02, (0.86 * WIDE_ASPECT) / aspect)) / 10
    : Math.round(10 * 1.08 * Math.max(1, WIDE_ASPECT / aspect)) / 10;
  const scale = sceneScale(w) * pull;
  return (
    <section
      ref={panel}
      data-tip={tip}
      className={`card view3d ${fill ? "is-fill" : ""}`}
      style={fill ? undefined : { height: PANEL_HEIGHT }}
      aria-label={`${title} in 3D`}
    >
      <Canvas
        key={pull}
        dpr={[1, 2]}
        camera={{ fov: 22, position: [0, 74 * scale, 62 * scale], near: 1, far: 2000 }}
        onCreated={({ camera }) => camera.lookAt(0, 0, -12 * scale)}
        style={{ background: "#ffffff" }}
      >
        <hemisphereLight args={["#ffffff", "#d9d9d4", 2.2]} />
        <directionalLight position={[30, 60, 40]} intensity={1.4} />
        <Floor w={w} />
        <DispatchTag w={w} tag={tag} />
        <Racks w={w} bins={bins} fade={fade} onHover={setHover} />
        <WalkLayer engine={engine} layout={layout} />
        <RushLayer engine={engine} layout={layout} />
        {layout === "trail" && <NightLayer engine={engine} />}
        <OrbitControls
          ref={controls}
          target={[0, 0, -12 * scale]}
          maxPolarAngle={Math.PI / 2.2}
          minDistance={8 * scale}
          maxDistance={400 * scale}
          enableDamping={false}
        />
      </Canvas>
      <div className="view3d-head">
        <div>
          <h2>{title}</h2>
          <p className="sub">{subtitle}</p>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="metric" style={{ fontSize: 26 }}>
            <AnimatedNumber value={metric} duration={400} />
            <small>m</small>
          </div>
          <div className="muted">per order · {month} to date</div>
          {delta && <div className="delta">{delta}</div>}
        </div>
      </div>
      <div className="view3d-dispatch" ref={tag}>
        DISPATCH
      </div>
      {status && (
        <div className="view3d-status" role="status">
          <span className="view3d-dot" aria-hidden="true" />
          {status}
        </div>
      )}
      <div className="view3d-tools no-print">
        {onExpand && (
          <button
            type="button"
            className="btn"
            onClick={onExpand}
            aria-label={`Full screen: ${title}`}
          >
            ⤢
          </button>
        )}
        <button type="button" className="btn" onClick={() => controls.current?.reset()}>
          Reset view
        </button>
      </div>
      {hover && (
        <div className="view3d-hover" style={{ left: hover.x + 12, top: hover.y + 12 }}>
          {label(w, hover.slot)} · {binRange(bins[hover.slot] ?? "-", edges)}
        </div>
      )}
    </section>
  );
}

type StageView = "both" | Layout;

function Stage({
  view,
  setView,
  onClose,
  date,
  panels,
  hud,
  timeline,
}: {
  view: StageView;
  setView: (v: StageView) => void;
  onClose: () => void;
  date: string;
  panels: (fill: true) => Record<Layout, React.ReactNode>;
  hud: React.ReactNode;
  timeline: React.ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) onClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);
  const shown = panels(true);
  return createPortal(
    <div
      className="stage"
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="3D replay, full screen"
    >
      <header className="stage-head">
        <strong>3D replay</strong>
        <span className="muted">{longDate(date)}</span>
        <span className="toolbar-gap" />
        <span className="seg" role="group" aria-label="Show">
          {(
            [
              ["both", "Both"],
              ["static", "Static"],
              ["trail", "Scentra"],
            ] as [StageView, string][]
          ).map(([v, text]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
              {text}
            </button>
          ))}
        </span>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (document.fullscreenElement) document.exitFullscreen();
            else root.current?.requestFullscreen?.().catch(() => undefined);
          }}
        >
          Hide browser bars
        </button>
        <button type="button" className="btn" onClick={onClose} aria-label="Close full screen">
          ✕ Close
        </button>
      </header>
      <div className={`stage-body is-${view}`}>
        <div className="stage-views">
          {view !== "trail" && shown.static}
          {view !== "static" && shown.trail}
        </div>
        <aside className="stage-side">{hud}</aside>
      </div>
      {timeline}
    </div>,
    document.body,
  );
}

export default function ThreeDTab({
  index,
  date,
  dayIndex,
  onDay,
  onNextDay,
}: {
  index: Index;
  date: string;
  dayIndex: number;
  onDay: (i: number) => void;
  onNextDay: () => void;
}) {
  const { day, error } = useDay(date);
  if (error)
    return (
      <main className="main">
        <div className="error">{error}</div>
      </main>
    );
  if (!day) return <main className="main muted">Loading {date}…</main>;
  return (
    <ThreeDView index={index} day={day} dayIndex={dayIndex} onDay={onDay} onNextDay={onNextDay} />
  );
}

function ThreeDView({
  index,
  day,
  dayIndex,
  onDay,
  onNextDay,
}: {
  index: Index;
  day: NonNullable<ReturnType<typeof useDay>["day"]>;
  dayIndex: number;
  onDay: (i: number) => void;
  onNextDay: () => void;
}) {
  const w = index.warehouse;
  const date = day.date;
  const playback = usePlayback();
  const [items, setItems] = useState<[string, string][] | null>(null);
  const [stage, setStage] = useState<StageView | null>(null);
  useEffect(() => {
    let active = true;
    loadItems().then(
      (found) => active && setItems(found),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);
  const replay = useReplay({
    w,
    day,
    playing: playback.playing,
    speed: playback.speed,
    detail: playback.detail,
    onNextDay,
  });
  const { engine } = replay;
  const moment: Moment = momentOf(engine, replay.time, replay.ready);
  const closeStage = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    setStage(null);
  }, []);

  const month = monthName(date);
  const saved = 100 * (1 - day.kpi.trail_mtd / day.kpi.static_mtd);
  const p = index.params;
  const halfLife = Math.log(0.5) / Math.log(1 - p.rho);
  const quarterlyMoves = int(index.totals.quarterly.moves);
  const fade = !playback.playing
    ? 500
    : playback.speed === "watch"
      ? 900
      : Math.min(700, 800 / playback.speed);

  const panels = (fill: boolean): Record<Layout, React.ReactNode> => ({
    static: (
      <Panel
        key="static"
        tip={fill ? undefined : "3d-static"}
        title="Static ABC layout"
        subtitle="Set once, never moves"
        metric={day.kpi.static_mtd}
        w={w}
        bins={day.static_bins}
        edges={index.bin_edges}
        month={month}
        engine={engine}
        layout="static"
        status={panelStatus(engine, moment, "static")}
        fade={fade}
        fill={fill}
        onExpand={fill ? undefined : () => setStage("static")}
      />
    ),
    trail: (
      <Panel
        key="trail"
        tip={fill ? undefined : "3d-scentra"}
        title="Scentra"
        subtitle={`Up to ${p.budget} moves a night`}
        metric={day.kpi.trail_mtd}
        delta={`${signed(-saved, 0)}% vs static`}
        w={w}
        bins={day.trail_bins}
        edges={index.bin_edges}
        month={month}
        engine={engine}
        layout="trail"
        status={panelStatus(engine, moment, "trail")}
        fade={fade}
        fill={fill}
        onExpand={fill ? undefined : () => setStage("trail")}
      />
    ),
  });

  const hud = (full: boolean) => (
    <ReplayHud
      engine={engine}
      moment={moment}
      items={items}
      focus={replay.focus}
      setFocus={replay.setFocus}
      detail={playback.detail}
      budget={p.budget}
      onFullScreen={full ? undefined : () => setStage("both")}
    />
  );

  const shown = stage === null ? panels(false) : null;
  return (
    <main className="main">
      <div className="kpis" aria-label="Today's numbers" data-tip="kpis">
        <div className="kpi">
          <div className="label">Walking saved</div>
          <div className="value">
            <AnimatedNumber value={saved} duration={400} />
            <small>%</small>
          </div>
          <div className="note">vs static, {month} to date</div>
        </div>
        <div className="kpi">
          <div className="label">Moves tonight</div>
          <div className="value">
            <AnimatedNumber value={day.kpi.moves_tonight} duration={400} />
            <small>of {p.budget}</small>
          </div>
          <a className="note kpi-link" href={`#/move-plan?day=${date}`}>
            See tonight's list →
          </a>
        </div>
        <div className="kpi">
          <div className="label">Net labour saved</div>
          <div className="value">
            <AnimatedNumber
              value={day.kpi.net_hours_ytd}
              format={(v) => signed(v)}
              duration={400}
            />
            <small>h</small>
          </div>
          <div className="note">year to date</div>
        </div>
        <div className="kpi">
          <div className="label">Moves this year</div>
          <div className="value">
            <AnimatedNumber value={day.kpi.moves_ytd} duration={400} />
          </div>
          <div className="note">quarterly re-slot: {quarterlyMoves}</div>
        </div>
      </div>
      {shown ? (
        <div className="pair">
          {shown.static}
          {shown.trail}
        </div>
      ) : (
        <div className="pair view3d-away">
          <p className="muted">The 3D view is open full screen.</p>
        </div>
      )}
      {stage === null && hud(false)}
      <div className="legend-row">
        <span className="legend-title">Trail strength (pick lines)</span>
        <div style={{ flex: "0 1 380px", minWidth: 220 }}>
          <RampLegend edges={index.bin_edges} />
        </div>
        <span className="legend-key">
          <span className="legend-swatch is-route" /> picker, route and picked slots
        </span>
        <More summary="Settings and assumptions" className="legend-more">
          <dl className="facts">
            <dt>Moves per night (K)</dt>
            <dd>{p.budget}</dd>
            <dt>Fade rate (ρ) · half-life {Math.round(halfLife)} days</dt>
            <dd>{p.rho}</dd>
            <dt>Threshold (θ) · swap if {1 + p.theta}× stronger</dt>
            <dd>{p.theta}</dd>
            <dt>Re-target when a slot is taken</dt>
            <dd>{p.retarget ? "on" : "off"}</dd>
          </dl>
          <p style={{ margin: "8px 0 0" }}>
            Tuned on year 1 only. Net labour uses {index.minutes_per_move} min per move
            (assumption). Walking replays use the same S-shape routes the engine measures, at{" "}
            {index.walking_speed_mps} m/s (assumption) sped up for viewing.
          </p>
        </More>
      </div>
      {stage !== null && (
        <Stage
          view={stage}
          setView={setStage}
          onClose={closeStage}
          date={date}
          panels={() => panels(true)}
          hud={hud(true)}
          timeline={
            <Timeline
              dates={index.dates}
              index={dayIndex}
              onChange={onDay}
              watchable
              className="timeline-stage"
            />
          }
        />
      )}
    </main>
  );
}
