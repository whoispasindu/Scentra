import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { analyse, type FloorPlanSpec, type PlanAnalysis } from "../lib/floorplan";
import { RAMP } from "../lib/layout";

const FLOOR = "#f4f3ef";
const WALL = "#3b3f46";
const DOCK = "#eb6834";
const RACK = "#9ec5f4";
const STRANDED = "#f3b8b2";
const SHADES = RAMP.slice(1).reverse();

export interface Overlay {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

export function drawPlan(
  canvas: HTMLCanvasElement,
  p: FloorPlanSpec,
  a: PlanAnalysis,
  px: number,
  heat: boolean,
  overlay?: Overlay | null,
) {
  const h = p.rows.length;
  const w = p.rows[0]?.length ?? 0;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(w * px * ratio));
  canvas.height = Math.max(1, Math.round(h * px * ratio));
  canvas.style.width = `${w * px}px`;
  canvas.style.height = `${h * px}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = FLOOR;
  ctx.fillRect(0, 0, w * px, h * px);
  const stranded = new Set(a.unreachable);
  const maxReach = Math.max(1, ...Array.from(a.rackReach));
  let rack = 0;
  const gap = px >= 6 ? 1 : 0;
  for (let r = 0; r < h; r++) {
    const row = p.rows[r];
    for (let c = 0; c < w; c++) {
      const code = row[c];
      if (code === ".") continue;
      if (code === "#") {
        const reach = a.rackReach[rack];
        ctx.fillStyle = stranded.has(r * w + c)
          ? STRANDED
          : heat && reach >= 0
            ? SHADES[
                Math.min(SHADES.length - 1, Math.floor((reach / (maxReach + 1)) * SHADES.length))
              ]
            : RACK;
        rack++;
      } else ctx.fillStyle = code === "X" ? WALL : DOCK;
      ctx.fillRect(c * px + gap / 2, r * px + gap / 2, px - gap, px - gap);
    }
  }
  if (px >= 10) {
    ctx.strokeStyle = "rgba(20, 23, 28, 0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= w; c++) {
      ctx.moveTo(c * px + 0.5, 0);
      ctx.lineTo(c * px + 0.5, h * px);
    }
    for (let r = 0; r <= h; r++) {
      ctx.moveTo(0, r * px + 0.5);
      ctx.lineTo(w * px, r * px + 0.5);
    }
    ctx.stroke();
  }
  if (px >= 12) {
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(px * 0.55)}px Inter, Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++)
        if (p.rows[r][c] === "D") ctx.fillText("D", c * px + px / 2, r * px + px / 2 + 0.5);
  }
  if (overlay) {
    const x = Math.min(overlay.c0, overlay.c1) * px;
    const y = Math.min(overlay.r0, overlay.r1) * px;
    const ow = (Math.abs(overlay.c1 - overlay.c0) + 1) * px;
    const oh = (Math.abs(overlay.r1 - overlay.r0) + 1) * px;
    ctx.fillStyle = "rgba(42, 120, 214, 0.18)";
    ctx.fillRect(x, y, ow, oh);
    ctx.strokeStyle = "#2a78d6";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, ow - 2, oh - 2);
  }
}

export function PlanLegend({ heat }: { heat: boolean }) {
  return (
    <div className="plan-legend">
      <span>
        <i style={{ background: heat ? SHADES[0] : RACK }} />
        Rack{heat ? " (dark = near dispatch)" : ""}
      </span>
      <span>
        <i style={{ background: FLOOR, outline: "1px solid #d6d5cf" }} />
        Aisle
      </span>
      <span>
        <i style={{ background: WALL }} />
        Wall
      </span>
      <span>
        <i style={{ background: DOCK }} />
        Dispatch
      </span>
    </div>
  );
}

export default function PlanPreview({
  plan,
  maxHeight = 420,
  compact = false,
}: {
  plan: FloorPlanSpec;
  maxHeight?: number;
  compact?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const analysis = useMemo(() => analyse(plan), [plan]);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const w = plan.rows[0]?.length ?? 1;
  const h = plan.rows.length;
  const px = width ? Math.max(1, Math.min(width / w, maxHeight / h, 24)) : 0;
  useEffect(() => {
    if (canvas.current && px) drawPlan(canvas.current, plan, analysis, px, true);
  }, [plan, analysis, px]);
  return (
    <figure ref={box} className="plan-preview">
      <div className="plan-preview-frame">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Floor plan ${plan.name}: ${analysis.racks} rack bays, ${analysis.slots} slots`}
        />
      </div>
      {!compact && <PlanLegend heat />}
    </figure>
  );
}
