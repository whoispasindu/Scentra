import { OrbitControls } from "@react-three/drei";
import { Canvas, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { RampLegend } from "../components/Legend";
import { AnimatedNumber, More } from "../components/Motion";
import type { Day, Index, WarehouseMeta } from "../data";
import { int, monthName, signed } from "../lib/format";
import { binColor, binRange, label, slotAt, slotCount, xDispatch } from "../lib/layout";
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

function usePanelWidth(): [React.RefObject<HTMLElement | null>, number] {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function Racks({
  w,
  bins,
  onHover,
}: {
  w: WarehouseMeta;
  bins: string;
  onHover: (h: Hover | null) => void;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const count = slotCount(w);
  const centre = ((w.aisles - 1) * w.aisle_pitch) / 2;

  useLayoutEffect(() => {
    const instances = mesh.current;
    if (!instances) return;
    const matrix = new THREE.Matrix4();
    for (let s = 0; s < count; s++) {
      const slot = slotAt(w, s);
      const offset = w.sides === 2 ? (slot.side === 1 ? 0.62 : -0.62) : 0;
      matrix.makeTranslation(slot.x - centre + offset, 0.3 + slot.level * 0.6, -slot.y);
      instances.setMatrixAt(s, matrix);
    }
    instances.instanceMatrix.needsUpdate = true;
  }, [w, count, centre]);

  useEffect(() => {
    const instances = mesh.current;
    if (!instances) return;
    const color = new THREE.Color();
    for (let s = 0; s < count; s++) {
      instances.setColorAt(s, color.set(binColor(bins[s] ?? "-")));
    }
    if (instances.instanceColor) instances.instanceColor.needsUpdate = true;
  }, [bins, count]);

  return (
    <instancedMesh
      ref={mesh}
      args={[undefined, undefined, count]}
      onPointerMove={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        if (event.instanceId === undefined) return;
        onHover({
          slot: event.instanceId,
          x: event.nativeEvent.offsetX,
          y: event.nativeEvent.offsetY,
        });
      }}
      onPointerOut={() => onHover(null)}
    >
      <boxGeometry args={[0.95, 0.5, 1.08]} />
      <meshLambertMaterial />
    </instancedMesh>
  );
}

function Floor({ w }: { w: WarehouseMeta }) {
  const centre = ((w.aisles - 1) * w.aisle_pitch) / 2;
  const width = w.aisles * w.aisle_pitch + 10;
  const depth = w.bays * w.bay_width;
  const uprights = useMemo(() => {
    const result: [number, number][] = [];
    for (let a = 0; a < w.aisles; a++) {
      for (const side of w.sides === 2 ? [-1, 1] : [1])
        result.push([a * w.aisle_pitch - centre + side * 1.12, 0]);
    }
    return result;
  }, [w, centre]);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, -depth / 2 + 2]}>
        <planeGeometry args={[width, depth + 12]} />
        <meshLambertMaterial color="#f3f3f1" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[xDispatch(w) - centre, 0.01, 4.2]}>
        <planeGeometry args={[14, 2.6]} />
        <meshLambertMaterial color="#9aa3ad" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 1.6]}>
        <planeGeometry args={[width - 6, 0.12]} />
        <meshBasicMaterial color="#d2d1cc" />
      </mesh>
      {uprights.map(([x], i) => (
        <mesh key={i} position={[x, 1.2, -depth / 2]}>
          <boxGeometry args={[0.06, 2.5, depth + 0.4]} />
          <meshLambertMaterial color="#b9b8b2" />
        </mesh>
      ))}
    </group>
  );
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
}: {
  title: string;
  subtitle: string;
  metric: number;
  delta?: string;
  w: WarehouseMeta;
  bins: string;
  edges: number[];
  month: string;
}) {
  const controls = useRef<OrbitControlsImpl>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [panel, width] = usePanelWidth();
  const aspect = width > 0 ? width / PANEL_HEIGHT : WIDE_ASPECT;
  const pull = Math.round(10 * 1.08 * Math.max(1, WIDE_ASPECT / aspect)) / 10;
  const scale = sceneScale(w) * pull;
  const dispatchLeft = { left: "18%", centre: "50%", right: "82%" }[w.dispatch];
  return (
    <section
      ref={panel}
      className="card"
      style={{ position: "relative", padding: 0, height: PANEL_HEIGHT, overflow: "hidden" }}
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
        <Racks w={w} bins={bins} onHover={setHover} />
        <OrbitControls
          ref={controls}
          target={[0, 0, -12 * scale]}
          maxPolarAngle={Math.PI / 2.2}
          minDistance={20 * scale}
          maxDistance={400 * scale}
          enableDamping={false}
        />
      </Canvas>
      <div
        style={{
          position: "absolute",
          top: 14,
          left: 16,
          right: 16,
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          pointerEvents: "none",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 15 }}>{title}</h2>
          <p className="sub" style={{ marginTop: 3 }}>
            {subtitle}
          </p>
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
      <div
        style={{
          position: "absolute",
          left: dispatchLeft,
          bottom: 12,
          transform: "translateX(-50%)",
          fontSize: 11.5,
          fontWeight: 700,
          letterSpacing: "0.06em",
          color: "#5b5e66",
          background: "#fff",
          border: "1px solid #e4e3df",
          borderRadius: 6,
          padding: "4px 10px",
          pointerEvents: "none",
        }}
      >
        DISPATCH
      </div>
      <button
        type="button"
        className="btn no-print"
        style={{ position: "absolute", right: 12, bottom: 10, minHeight: 32 }}
        onClick={() => controls.current?.reset()}
      >
        Reset view
      </button>
      {hover && (
        <div
          role="status"
          style={{
            position: "absolute",
            left: Math.min(hover.x + 12, 9999),
            top: hover.y + 12,
            background: "#14171c",
            color: "#fff",
            fontSize: 12,
            borderRadius: 6,
            padding: "6px 8px",
            pointerEvents: "none",
            whiteSpace: "nowrap",
          }}
        >
          {label(w, hover.slot)} · {binRange(bins[hover.slot] ?? "-", edges)}
        </div>
      )}
    </section>
  );
}

function MoveList({ day }: { day: Day }) {
  const rows = day.moves.flatMap((m) => [
    {
      key: `${m.n}-in`,
      inward: true,
      name: m.name || m.sku,
      loc: `${m.from.slice(0, 7)} \u2192 ${m.to.slice(0, 7)}`,
    },
    ...(m.partner_sku
      ? [
          {
            key: `${m.n}-out`,
            inward: false,
            name: m.partner_name || m.partner_sku,
            loc: `${m.to.slice(0, 7)} \u2192 ${m.from.slice(0, 7)}`,
          },
        ]
      : []),
  ]);
  return (
    <section className="card" style={{ padding: "14px 16px" }}>
      <h3>
        Tonight's move list<span>{day.kpi.moves_tonight} moves</span>
      </h3>
      {rows.length === 0 && <p className="sub">No move clears the threshold tonight.</p>}
      {rows.map((row) => (
        <div
          key={row.key}
          className="row-in"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 0",
            borderTop: "1px solid #efeeea",
            fontSize: 12,
          }}
        >
          <span
            title={row.inward ? "Moves closer to dispatch" : "Partner takes the old slot"}
            style={{
              flex: "none",
              width: 18,
              height: 18,
              borderRadius: 5,
              background: row.inward ? "#e3effc" : "#f0efec",
              color: row.inward ? "#1c5cab" : "#5b5e66",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path
                d={row.inward ? "M5 8.5V1.5M2 4.5l3-3 3 3" : "M5 1.5v7M2 5.5l3 3 3-3"}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span
            style={{
              flex: "1 1 auto",
              minWidth: 0,
              fontWeight: 600,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {row.name}
          </span>
          <span style={{ flex: "none", color: "#5b5e66", fontSize: 11.5 }}>{row.loc}</span>
        </div>
      ))}
    </section>
  );
}

export default function ThreeDTab({ index, date }: { index: Index; date: string }) {
  const { day, error } = useDay(date);
  if (error)
    return (
      <main className="main">
        <div className="error">{error}</div>
      </main>
    );
  if (!day) return <main className="main muted">Loading {date}…</main>;
  const w = index.warehouse;
  const month = monthName(date);
  const saved = 100 * (1 - day.kpi.trail_mtd / day.kpi.static_mtd);
  const p = index.params;
  const halfLife = Math.log(0.5) / Math.log(1 - p.rho);
  return (
    <main className="main">
      <div className="row">
        <div className="grow" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Panel
            title="Static ABC layout"
            subtitle="Set once, never moves"
            metric={day.kpi.static_mtd}
            w={w}
            bins={day.static_bins}
            edges={index.bin_edges}
            month={month}
          />
          <Panel
            title="Scentra"
            subtitle={`Up to ${p.budget} moves a night`}
            metric={day.kpi.trail_mtd}
            delta={`${signed(-saved, 0)}% vs static`}
            w={w}
            bins={day.trail_bins}
            edges={index.bin_edges}
            month={month}
          />
        </div>
        <aside className="side" aria-label="Today's numbers">
          <div className="kpis">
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
              </div>
              <div className="note">budget K = {p.budget}</div>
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
              <div className="note">quarterly: {int(index.totals.quarterly.moves)} / yr</div>
            </div>
          </div>
          <MoveList day={day} />
          <section className="card" style={{ padding: "14px 16px" }}>
            <h3>
              Trail strength<span>pick lines</span>
            </h3>
            <RampLegend edges={index.bin_edges} />
            <More summary="Settings and assumptions">
              <dl
                style={{
                  margin: 0,
                  display: "grid",
                  gridTemplateColumns: "minmax(0,1fr) auto",
                  gap: "7px 12px",
                  fontSize: 12,
                }}
              >
                <dt className="muted">Moves per night (K)</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{p.budget}</dd>
                <dt className="muted">Fade rate (ρ) · half-life {Math.round(halfLife)} days</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{p.rho}</dd>
                <dt className="muted">Threshold (θ) · swap if {1 + p.theta}× stronger</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{p.theta}</dd>
                <dt className="muted">Re-target when a slot is taken</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{p.retarget ? "on" : "off"}</dd>
              </dl>
              <p className="muted" style={{ margin: "8px 0 0" }}>
                Tuned on year 1 only. Trails fade {Math.round(p.rho * 100)}% nightly. Net labour
                uses {index.minutes_per_move} min per move (assumption).
              </p>
            </More>
          </section>
        </aside>
      </div>
    </main>
  );
}
