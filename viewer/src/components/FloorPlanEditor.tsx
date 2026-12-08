import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  analyse,
  fromFile,
  lineCells,
  MAX_LEVELS,
  MAX_SIDE,
  rectCells,
  resize,
  setCells,
  TEMPLATES,
  type CellCode,
  type FloorPlanSpec,
} from "../lib/floorplan";
import { duplicates, generateLabels, planFile, racksOf, withLabels } from "../lib/naming";
import FileGuide from "./FileGuide";
import NamingPanel from "./NamingPanel";
import { drawPlan, PlanLegend, type Overlay } from "./PlanCanvas";

const PLAN_EXAMPLE = ["#.##.##.#", "#.##.##.#", "#.##.##.#", ".........", "XXXXDXXXX"].join("\n");

const TOOLS: { code: CellCode; label: string; key: string; swatch: string }[] = [
  { code: "#", label: "Rack", key: "1", swatch: "#9ec5f4" },
  { code: ".", label: "Aisle", key: "2", swatch: "#f4f3ef" },
  { code: "X", label: "Wall", key: "3", swatch: "#3b3f46" },
  { code: "D", label: "Dispatch", key: "4", swatch: "#eb6834" },
];

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function NumberInput({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(String(value));
  }
  return (
    <label className="field">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const v = Number(text);
          if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
          else setText(String(value));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

export default function FloorPlanEditor({
  initial,
  onDone,
  onCancel,
}: {
  initial: FloorPlanSpec;
  onDone: (plan: FloorPlanSpec) => void;
  onCancel: () => void;
}) {
  const [plan, setPlan] = useState(initial);
  const [past, setPast] = useState<FloorPlanSpec[]>([]);
  const [future, setFuture] = useState<FloorPlanSpec[]>([]);
  const [tool, setTool] = useState<CellCode>("#");
  const [rectMode, setRectMode] = useState(false);
  const [brush, setBrush] = useState(1);
  const [heat, setHeat] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(10);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"layout" | "names">("layout");
  const [planGuide, setPlanGuide] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const stroke = useRef<{ last: [number, number]; start: [number, number]; rect: boolean } | null>(
    null,
  );
  const analysis = useMemo(() => analyse(plan), [plan]);
  const w = plan.rows[0]?.length ?? 0;
  const h = plan.rows.length;
  const px = Math.max(2, Math.round(fit * zoom * 10) / 10);

  const commit = useCallback(
    (next: FloorPlanSpec) => {
      setPast((p) => [...p.slice(-60), plan]);
      setFuture([]);
      setPlan(next);
    },
    [plan],
  );

  const undo = useCallback(() => {
    if (!past.length) return;
    setFuture((f) => [plan, ...f]);
    setPlan(past[past.length - 1]);
    setPast(past.slice(0, -1));
  }, [past, plan]);

  const redo = useCallback(() => {
    if (!future.length) return;
    setPast((p) => [...p, plan]);
    setPlan(future[0]);
    setFuture(future.slice(1));
  }, [future, plan]);

  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      setFit(
        Math.max(
          3,
          Math.min(28, Math.floor(Math.min((rect.width - 24) / w, (rect.height - 24) / h))),
        ),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [w, h]);

  useEffect(() => {
    if (canvas.current) drawPlan(canvas.current, plan, analysis, px, heat, overlay);
  }, [plan, analysis, px, heat, overlay]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).tagName === "INPUT") return;
      const found = TOOLS.find((t) => t.key === event.key);
      if (found) setTool(found.code);
      else if (event.key.toLowerCase() === "r") setRectMode((v) => !v);
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
      } else if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, onCancel]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const cellAt = (event: React.PointerEvent): [number, number] => {
    const rect = (event.target as HTMLCanvasElement).getBoundingClientRect();
    return [
      Math.max(0, Math.min(h - 1, Math.floor((event.clientY - rect.top) / px))),
      Math.max(0, Math.min(w - 1, Math.floor((event.clientX - rect.left) / px))),
    ];
  };

  const brushCells = (cells: [number, number][]): [number, number][] =>
    brush === 1 ? cells : cells.flatMap(([r, c]) => rectCells(r, c, r + brush - 1, c + brush - 1));

  const paint = (base: FloorPlanSpec, cells: [number, number][]) => ({
    ...base,
    rows: setCells(base.rows, cells, tool),
  });

  const onPointerDown = (event: React.PointerEvent) => {
    event.preventDefault();
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    const cell = cellAt(event);
    const rect = rectMode || event.shiftKey;
    stroke.current = { last: cell, start: cell, rect };
    if (rect) setOverlay({ r0: cell[0], c0: cell[1], r1: cell[0], c1: cell[1] });
    else commit(paint(plan, brushCells([cell])));
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const cell = cellAt(event);
    setHover(cell);
    const s = stroke.current;
    if (!s) return;
    if (s.rect) {
      setOverlay({ r0: s.start[0], c0: s.start[1], r1: cell[0], c1: cell[1] });
      return;
    }
    if (cell[0] === s.last[0] && cell[1] === s.last[1]) return;
    setPlan((current) =>
      paint(current, brushCells(lineCells(s.last[0], s.last[1], cell[0], cell[1]))),
    );
    s.last = cell;
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const s = stroke.current;
    stroke.current = null;
    if (!s?.rect) return;
    const cell = cellAt(event);
    setOverlay(null);
    commit(paint(plan, rectCells(s.start[0], s.start[1], cell[0], cell[1])));
  };

  const readFile = async (file: File) => {
    try {
      const next = fromFile(await file.text(), file.name.replace(/\.[^.]+$/, ""));
      commit(next);
      setFileError(null);
      setZoom(1);
    } catch (e) {
      setFileError(`Could not read ${file.name}: ${(e as Error).message}`);
    }
  };

  const labels = useMemo(() => generateLabels(plan), [plan]);
  const repeated = useMemo(() => duplicates(labels), [labels]);
  const rackIndex = useMemo(
    () => new Map(racksOf(plan).map(([r, c], i) => [`${r},${c}`, i])),
    [plan],
  );
  const hoverRack = hover ? rackIndex.get(`${hover[0]},${hover[1]}`) : undefined;
  const hoverCodes =
    hoverRack === undefined
      ? ""
      : plan.levels === 1
        ? labels[hoverRack]
        : `${labels[hoverRack * plan.levels]} … ${labels[hoverRack * plan.levels + plan.levels - 1]}`;
  const ok = analysis.problems.length === 0 && repeated.length === 0;
  const blockers = [
    ...analysis.problems,
    ...(repeated.length ? [`Location code ${repeated[0]} is used twice.`] : []),
  ];
  const widthM = (w * plan.cell_size).toFixed(0);
  const heightM = (h * plan.cell_size).toFixed(0);

  return createPortal(
    <div className="drawer-backdrop" role="presentation">
      <div className="drawer" role="dialog" aria-label="Warehouse drawer" aria-modal="true">
        <header className="drawer-head">
          <div className="drawer-title">
            <strong>Warehouse drawer</strong>
            <input
              className="drawer-name"
              value={plan.name}
              aria-label="Plan name"
              onChange={(e) => setPlan({ ...plan, name: e.target.value })}
            />
          </div>
          <div className="drawer-head-actions">
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!ok}
              onClick={() => onDone(withLabels(plan))}
              title={ok ? undefined : blockers.join(" ")}
            >
              Use this plan
            </button>
          </div>
        </header>
        <div className="drawer-body">
          <aside className="drawer-side">
            <div className="seg side-tabs" role="group" aria-label="Drawer panels">
              <button
                type="button"
                aria-pressed={panel === "layout"}
                onClick={() => setPanel("layout")}
              >
                Layout
              </button>
              <button
                type="button"
                aria-pressed={panel === "names"}
                onClick={() => setPanel("names")}
              >
                Location names
              </button>
            </div>
            {panel === "names" ? (
              <NamingPanel
                plan={plan}
                labels={labels}
                repeated={repeated}
                update={setPlan}
                commit={commit}
              />
            ) : (
              <>
                <section>
                  <h3>Start from</h3>
                  <div className="template-list">
                    {TEMPLATES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className="template"
                        onClick={() => {
                          commit({ ...t.make(), naming: plan.naming });
                          setZoom(1);
                        }}
                      >
                        <strong>{t.name}</strong>
                        <span>{t.note}</span>
                      </button>
                    ))}
                  </div>
                </section>
                <section>
                  <h3>Size</h3>
                  <div className="side-grid">
                    <NumberInput
                      label="Width (cells)"
                      value={w}
                      min={3}
                      max={MAX_SIDE}
                      onChange={(v) => commit({ ...plan, rows: resize(plan.rows, v, h) })}
                    />
                    <NumberInput
                      label="Depth (cells)"
                      value={h}
                      min={3}
                      max={MAX_SIDE}
                      onChange={(v) => commit({ ...plan, rows: resize(plan.rows, w, v) })}
                    />
                    <NumberInput
                      label="Cell size (m)"
                      value={plan.cell_size}
                      min={0.2}
                      max={10}
                      step={0.1}
                      onChange={(v) => commit({ ...plan, cell_size: v })}
                    />
                    <NumberInput
                      label="Shelf levels"
                      value={plan.levels}
                      min={1}
                      max={MAX_LEVELS}
                      onChange={(v) => commit({ ...plan, levels: Math.round(v) })}
                    />
                  </div>
                  <p className="muted" style={{ margin: "8px 0 0" }}>
                    {widthM} m × {heightM} m floor. One rack cell is one bay.
                  </p>
                </section>
                <section>
                  <h3>File</h3>
                  <div className="side-buttons">
                    <button type="button" className="btn" onClick={() => setPlanGuide(true)}>
                      Import plan
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        download(
                          `${plan.name.replace(/[^\w-]+/g, "_") || "floor_plan"}.json`,
                          planFile(plan),
                        )
                      }
                    >
                      Export plan
                    </button>
                  </div>
                  {fileError && <p className="drawer-error">{fileError}</p>}
                  <p className="muted" style={{ margin: "8px 0 0" }}>
                    Export saves the drawing and its location names.
                  </p>
                </section>
              </>
            )}
          </aside>
          <section className="drawer-main">
            <div className="drawer-toolbar">
              <div className="seg" role="group" aria-label="Paint">
                {TOOLS.map((t) => (
                  <button
                    key={t.code}
                    type="button"
                    aria-pressed={tool === t.code}
                    onClick={() => setTool(t.code)}
                    title={`${t.label} (key ${t.key})`}
                  >
                    <i className="swatch" style={{ background: t.swatch }} />
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="seg" role="group" aria-label="Brush">
                <button type="button" aria-pressed={!rectMode} onClick={() => setRectMode(false)}>
                  Brush
                </button>
                <button
                  type="button"
                  aria-pressed={rectMode}
                  onClick={() => setRectMode(true)}
                  title="Drag a box (key R, or hold Shift)"
                >
                  Box
                </button>
              </div>
              {!rectMode && (
                <div className="seg" role="group" aria-label="Brush size">
                  {[1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={brush === n}
                      onClick={() => setBrush(n)}
                    >
                      {n}×{n}
                    </button>
                  ))}
                </div>
              )}
              <span className="toolbar-gap" />
              <button
                type="button"
                className="btn"
                onClick={undo}
                disabled={!past.length}
                title="Undo (Ctrl+Z)"
              >
                ↶ Undo
              </button>
              <button
                type="button"
                className="btn"
                onClick={redo}
                disabled={!future.length}
                title="Redo (Ctrl+Y)"
              >
                ↷ Redo
              </button>
              <button
                type="button"
                className="btn"
                aria-pressed={heat}
                onClick={() => setHeat(!heat)}
              >
                {heat ? "Distance shading on" : "Distance shading off"}
              </button>
              <div className="seg" role="group" aria-label="Zoom">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))}
                  aria-label="Zoom out"
                >
                  −
                </button>
                <button type="button" onClick={() => setZoom(1)}>
                  Fit
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(4, z * 1.25))}
                  aria-label="Zoom in"
                >
                  +
                </button>
              </div>
            </div>
            <div ref={stage} className="drawer-stage">
              <canvas
                ref={canvas}
                className="drawer-canvas"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerLeave={() => setHover(null)}
                aria-label="Floor plan canvas: drag to paint cells"
              />
            </div>
            <footer className="drawer-status">
              <PlanLegend heat={heat} />
              <span className="drawer-counts">
                <strong>{analysis.racks.toLocaleString()}</strong> bays × {plan.levels} levels ={" "}
                <strong>{analysis.slots.toLocaleString()}</strong> slots · {analysis.docks} dispatch
                · farthest rack {analysis.farthestMetres.toFixed(0)} m
              </span>
              <span className="drawer-hover" aria-live="off">
                {hover ? (
                  <>
                    Row {hover[0] + 1}, column {hover[1] + 1}
                    {hoverCodes && (
                      <>
                        {" · "}
                        <strong className="hover-code">{hoverCodes}</strong>
                      </>
                    )}
                  </>
                ) : (
                  "Point at a cell to see its row, column and location codes"
                )}
              </span>
              {blockers.length > 0 ? (
                <span className="drawer-problems" role="status">
                  {blockers.join(" ")}
                </span>
              ) : (
                <span className="drawer-ok" role="status">
                  ✓ Ready to simulate
                </span>
              )}
            </footer>
          </section>
        </div>
      </div>
      {planGuide && (
        <FileGuide
          title="Import a floor plan"
          intro={
            <>
              A plan file exported from this drawer (.json), or a plain text file: one line per row
              of cells, one character per cell.
            </>
          }
          text={PLAN_EXAMPLE}
          columns={[
            { name: "#", need: "optional", text: "Rack bay (one bay, all shelf levels)" },
            { name: ".", need: "optional", text: "Aisle floor pickers walk on" },
            { name: "X", need: "optional", text: "Wall, pillar or anything in the way" },
            { name: "D", need: "required", text: "Dispatch point (at least one)" },
          ]}
          notes={
            <>
              Every line must be the same length, up to {MAX_SIDE} × {MAX_SIDE} cells. A text file
              uses 1.2 m cells and 4 levels; change them after importing. Every rack needs an aisle
              next to it.
            </>
          }
          downloads={[
            {
              label: "Download this example",
              name: "floor_plan_example.txt",
              text: PLAN_EXAMPLE + "\n",
              type: "text/plain",
            },
          ]}
          accept=".json,.txt"
          chooseLabel="Choose plan file"
          onClose={() => setPlanGuide(false)}
          onFile={(file) => void readFile(file)}
        />
      )}
    </div>,
    document.body,
  );
}
