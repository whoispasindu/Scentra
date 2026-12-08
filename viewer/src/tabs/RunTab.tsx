import { useEffect, useMemo, useRef, useState } from "react";
import { dataUrl, type Index } from "../data";
import { engine } from "../engine/client";
import type {
  CheckResult,
  Inspection,
  LocationsCheck,
  Mapping,
  Policy,
  RunResult,
  RunSettings,
} from "../engine/messages";
import { int, monthName, shortDate, signed } from "../lib/format";
import WarehousePreview from "../components/WarehousePreview";
import FloorPlanEditor from "../components/FloorPlanEditor";
import FileGuide from "../components/FileGuide";
import { generateLabels, toCsv, withLabels } from "../lib/naming";
import LocationsStep, { type LocationsFile } from "../components/LocationsStep";
import PlanPreview from "../components/PlanCanvas";
import { analyse, fromRectangle, type FloorPlanSpec, type RectangleSpec } from "../lib/floorplan";
import { label, slotCount } from "../lib/layout";
import { href } from "../route";
import { NEXT_STEPS } from "../lib/tour";
import { AnimatedNumber, More } from "../components/Motion";
import SaveProfile from "../components/SaveProfile";

const FIELDS: { key: keyof Mapping; label: string; required: boolean }[] = [
  { key: "order_id", label: "Order id", required: true },
  { key: "sku", label: "Product code", required: true },
  { key: "date", label: "Order date", required: true },
  { key: "quantity", label: "Quantity (optional)", required: false },
  { key: "name", label: "Product name (optional)", required: false },
];
const POLICY_NAMES: Record<Policy, string> = {
  current: "Your current layout",
  static: "Static ABC layout",
  quarterly: "Quarterly full re-slot",
  scentra: "Scentra",
};

function policyName(policy: Policy, baseline: RunResult["baseline"]): string {
  if (baseline === "current" && policy === "static") return "ABC re-slot once, then static";
  if (baseline === "current" && policy === "current") return "Your current layout, unchanged";
  return POLICY_NAMES[policy];
}

const baselineName = (baseline: RunResult["baseline"]) =>
  baseline === "current" ? "your current layout" : "static";
const SAMPLE_NAME = "sample_orders.csv.gz";
const ORDER_EXAMPLE = [
  ["Order No", "Item Code", "Item Name", "Qty", "Order Date"],
  ["520899", "20724", "RED SPOTTY CHARLOTTE BAG", "10", "2010-09-01 09:25"],
  ["520899", "22554", "PLASTERS IN TIN WOODLAND ANIMALS", "12", "2010-09-01 09:25"],
  ["520899", "22555", "PLASTERS IN TIN STRONGMAN", "12", "2010-09-01 09:25"],
  ["520899", "22139", "RETRO SPOT TEA SET CERAMIC 11 PC", "9", "2010-09-01 09:25"],
];
const LARGE_FILE = 80 * 1024 * 1024;

type Stage = "start" | "loading" | "mapping" | "checked" | "running" | "done";
type Settings = Omit<RunSettings, "warehouse"> & { warehouse: RectangleSpec };
type Shape = "rectangle" | "plan";
type Opened = { mapping: Mapping; dayfirst: boolean; check: CheckResult };

function guessDayFirst(inspection: Inspection, dateColumn: string): boolean {
  const column = inspection.headers.indexOf(dateColumn);
  for (const row of inspection.preview) {
    const match = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/.exec(row[column] ?? "");
    if (match && Number(match[1]) > 12) return true;
    if (match && Number(match[2]) > 12) return false;
  }
  return false;
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function Step({
  n,
  title,
  aside,
  children,
}: {
  n: number;
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      className="card"
      data-tip={`run-step-${n}`}
      style={{ display: "flex", flexDirection: "column", gap: 14 }}
      aria-labelledby={`step${n}`}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span className="badge-num">{n}</span>
        <h2 id={`step${n}`} style={{ fontSize: 16 }}>
          {title}
        </h2>
        <span style={{ marginLeft: "auto" }}>{aside}</span>
      </div>
      {children}
    </section>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
}) {
  return (
    <label className="field">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => {
          const v = Number(event.target.value);
          if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
        }}
      />
    </label>
  );
}

function MonthlyChart({ result }: { result: RunResult }) {
  const series = result.monthly_metres_per_order;
  const months = Object.keys(series.static ?? {}).sort();
  if (months.length < 2) return null;
  const shown = Object.keys(series);
  const values = months.flatMap((m) => shown.map((p) => series[p][m]));
  const lo = Math.floor(Math.min(...values) / 20) * 20;
  const hi = Math.ceil(Math.max(...values) / 20) * 20;
  const x = (i: number) => 60 + (i * 560) / (months.length - 1);
  const y = (v: number) => 192 - ((v - lo) / (hi - lo || 1)) * 180;
  const line = (p: string) =>
    months.map((m, i) => `${x(i)},${y(series[p][m]).toFixed(1)}`).join(" ");
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <div>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
        Walking per order by month
      </div>
      <svg
        viewBox="0 0 640 220"
        role="img"
        aria-label="Monthly walking per order for static, quarterly and Scentra"
        style={{ width: "100%", height: "auto" }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={48} x2={630} y1={y(t)} y2={y(t)} stroke="#ecebe7" />
            <text x={40} y={y(t) + 4} fontSize={11} fill="#5b5e66" textAnchor="end">
              {Math.round(t)} m
            </text>
          </g>
        ))}
        {series.current && (
          <polyline
            points={line("current")}
            fill="none"
            stroke="#c2c4c9"
            strokeWidth={2}
            strokeDasharray="2 4"
          />
        )}
        <polyline points={line("static")} fill="none" stroke="#8a8d94" strokeWidth={2} />
        <polyline
          points={line("quarterly")}
          fill="none"
          stroke="#8a8d94"
          strokeWidth={2}
          strokeDasharray="6 5"
        />
        <polyline
          points={line("scentra")}
          fill="none"
          stroke="#2a78d6"
          strokeWidth={3}
          strokeLinejoin="round"
        />
        {months.map((m, i) => (
          <text key={m} x={x(i)} y={212} fontSize={11} fill="#5b5e66" textAnchor="middle">
            {monthName(m)}
          </text>
        ))}
      </svg>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "6px 20px",
          fontSize: 12.5,
          color: "#5b5e66",
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 22, height: 3, borderRadius: 2, background: "#2a78d6" }} />
          Scentra
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 22, height: 2, background: "#8a8d94" }} />
          {series.current ? "ABC once, then static" : "Static"}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <svg width="22" height="4" aria-hidden="true">
            <line
              x1="0"
              y1="2"
              x2="22"
              y2="2"
              stroke="#8a8d94"
              strokeWidth="2"
              strokeDasharray="5 4"
            />
          </svg>
          Quarterly re-slot
        </span>
        {series.current && (
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <svg width="22" height="4" aria-hidden="true">
              <line
                x1="0"
                y1="2"
                x2="22"
                y2="2"
                stroke="#c2c4c9"
                strokeWidth="2"
                strokeDasharray="2 4"
              />
            </svg>
            Your current layout
          </span>
        )}
      </div>
    </div>
  );
}

function Results({ result, fileName }: { result: RunResult; fileName: string }) {
  const by = Object.fromEntries(result.summary.map((s) => [s.policy, s]));
  const scentra = by.scentra;
  const quarterly = by.quarterly;
  const baseRow = by[result.baseline];
  const against = baselineName(result.baseline);
  const used = result.tonight.reduce((sum, m) => sum + m.moves, 0);
  return (
    <>
      <section
        className="card"
        style={{ display: "flex", flexDirection: "column", gap: 16 }}
        aria-label="Results summary"
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: "8px 16px",
          }}
        >
          <div>
            <h2>Results on your orders</h2>
            <p className="sub">
              Test period from {shortDate(result.split_date)} to{" "}
              {result.tonight_date ? shortDate(result.tonight_date) : "the end"} ·{" "}
              {int(result.orders_tested)} orders
            </p>
          </div>
          <span className="chip chip-warn">Simulated, not measured</span>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
            gap: 10,
          }}
        >
          <div className="kpi">
            <div className="label">Walking per order</div>
            <div className="value">
              <AnimatedNumber value={scentra.metres_per_order} />
              <small>m</small>
            </div>
            <div className="delta">
              {signed(-scentra.walking_saved_pct, 1)}% vs {against}{" "}
              {Math.round(baseRow.metres_per_order)} m
            </div>
          </div>
          <div className="kpi">
            <div className="label">Moves in the test period</div>
            <div className="value">
              <AnimatedNumber value={scentra.moves} />
            </div>
            <div className="note">quarterly re-slot: {int(quarterly.moves)}</div>
          </div>
          <div className="kpi">
            <div className="label">Net labour saved</div>
            <div className="value">
              <AnimatedNumber value={scentra.net_labour_hours} format={(v) => signed(v)} />
              <small>h</small>
            </div>
            <div className="note">quarterly: {signed(quarterly.net_labour_hours)} h</div>
          </div>
        </div>
        <MonthlyChart result={result} />
        <More summary="Full comparison table">
          <div className="scroll-x">
            <table className="table" style={{ minWidth: 520, fontSize: 14 }}>
              <thead>
                <tr>
                  <th>Layout policy</th>
                  <th style={{ textAlign: "right" }}>Walk / order</th>
                  <th style={{ textAlign: "right" }}>
                    vs {result.baseline === "current" ? "current" : "static"}
                  </th>
                  <th style={{ textAlign: "right" }}>Moves</th>
                  <th style={{ textAlign: "right" }}>Net hours</th>
                </tr>
              </thead>
              <tbody>
                {result.summary.map((s) => (
                  <tr
                    key={s.policy}
                    style={{
                      background: s.policy === "scentra" ? "#eef5fd" : undefined,
                      fontWeight: s.policy === "scentra" ? 700 : 400,
                    }}
                  >
                    <td>{policyName(s.policy, result.baseline)}</td>
                    <td style={{ textAlign: "right" }}>{s.metres_per_order.toFixed(1)} m</td>
                    <td style={{ textAlign: "right" }}>
                      {s.policy === result.baseline ? "—" : `${signed(-s.walking_saved_pct, 1)}%`}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {int(s.moves)}
                      {s.start_moves > 0 && (
                        <div className="muted" style={{ fontWeight: 400 }}>
                          {int(s.start_moves)} on day one
                        </div>
                      )}
                    </td>
                    <td
                      style={{
                        textAlign: "right",
                        color:
                          s.net_labour_hours < 0
                            ? "#b42318"
                            : s.net_labour_hours > 0
                              ? "#0f7a3d"
                              : undefined,
                      }}
                    >
                      {signed(s.net_labour_hours)} h
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ margin: "8px 0 0" }}>
            Net hours = walking hours saved versus {against}, minus moves ×{" "}
            {result.minutes_per_move} min (assumption).
            {result.baseline === "current" &&
              " The ABC and quarterly layouts first re-slot your whole warehouse; those moves count."}
          </p>
        </More>
        {result.warnings.length > 0 && (
          <div className="notice">
            {result.warnings.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>
        )}
      </section>
      <section
        className="card"
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
        aria-label="Tonight's move list"
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: 10,
            alignItems: "center",
          }}
        >
          <div>
            <h2 style={{ fontSize: 16 }}>Tonight's move list</h2>
            <p className="sub">
              {result.tonight_date ? shortDate(result.tonight_date) : "After the last day"} · {used}{" "}
              moves
            </p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                download("scentra_moves_tonight.csv", result.move_list_csv, "text/csv")
              }
            >
              Move list (CSV)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                download(
                  "scentra_results.json",
                  JSON.stringify({ file: fileName, ...result }, null, 1),
                  "application/json",
                )
              }
            >
              All results (JSON)
            </button>
          </div>
        </div>
        <div className="scroll-x">
          <table className="table" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th>#</th>
                <th>Product moving closer</th>
                <th>From → to</th>
                <th>Swaps with</th>
                <th style={{ textAlign: "right" }}>Moves</th>
              </tr>
            </thead>
            <tbody>
              {result.tonight.map((m) => (
                <tr key={m.order}>
                  <td style={{ fontWeight: 700 }}>{m.order}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{m.product || m.sku}</div>
                    <div className="muted">
                      {m.sku} · trail {m.trail}
                    </div>
                  </td>
                  <td style={{ whiteSpace: "nowrap", color: "#5b5e66" }}>
                    {m.from_location} →{" "}
                    <strong style={{ color: "#14171c" }}>{m.to_location}</strong>
                  </td>
                  <td>
                    {m.partner_sku ? (
                      <>
                        <div>{m.partner_product || m.partner_sku}</div>
                        <div className="muted">trail {m.partner_trail} · takes old slot</div>
                      </>
                    ) : (
                      <span className="muted">Empty slot, no swap needed</span>
                    )}
                  </td>
                  <td style={{ textAlign: "right" }}>{m.moves}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.tonight.length === 0 && (
            <p className="sub">No move clears the threshold after the last day.</p>
          )}
        </div>
        <More summary="How to read locations">
          {result.baseline === "current"
            ? "Locations are your slot names. Products marked fixed in your locations file never appear here."
            : "A03-B21-R3 is aisle 3, bay 21, right side, level 3."}
        </More>
      </section>
    </>
  );
}

function NextSteps() {
  return (
    <section
      id="next-steps"
      className="card"
      style={{ display: "flex", flexDirection: "column", gap: 12, scrollMarginTop: 80 }}
      aria-labelledby="next-title"
    >
      <div>
        <h2 id="next-title">What to look at next</h2>
        <p className="sub">See how Scentra gets there, on a full year of real orders.</p>
      </div>
      <ol className="next-steps">
        {NEXT_STEPS.map((step, i) => (
          <li key={step.tab}>
            <a href={href({ tab: step.tab, day: null })} style={{ animationDelay: `${i * 60}ms` }}>
              <span className="badge-num">{i + 2}</span>
              <span style={{ minWidth: 0 }}>
                <strong>{step.title}</strong>
                <span className="sub" style={{ display: "block", margin: "2px 0 0" }}>
                  {step.why}
                </span>
              </span>
              <span aria-hidden="true" className="next-arrow">
                →
              </span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function RunTab({ index }: { index: Index }) {
  const [stage, setStage] = useState<Stage>("start");
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [dayfirst, setDayfirst] = useState(false);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [splitIndex, setSplitIndex] = useState(0);
  const [progress, setProgress] = useState<{ policy: string; done: number; total: number } | null>(
    null,
  );
  const [result, setResult] = useState<RunResult | null>(null);
  const [orderGuide, setOrderGuide] = useState(false);
  const [locations, setLocations] = useState<LocationsFile | null>(null);
  const [locCheck, setLocCheck] = useState<{ key: string; check: LocationsCheck } | null>(null);
  const [locError, setLocError] = useState<{ key: string; message: string } | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState<Shape>("rectangle");
  const [floor, setFloor] = useState<FloorPlanSpec | null>(null);
  const [drawing, setDrawing] = useState(false);
  const planInfo = useMemo(() => (floor ? analyse(floor) : null), [floor]);
  const usePlan = shape === "plan" && !!floor && !!planInfo;
  const [settings, setSettings] = useState<Settings>(() => ({
    warehouse: {
      aisles: index.warehouse.aisles,
      bays: index.warehouse.bays,
      levels: index.warehouse.levels,
      sides: index.warehouse.sides,
      aisle_pitch: index.warehouse.aisle_pitch,
      bay_width: index.warehouse.bay_width,
      dispatch: index.warehouse.dispatch,
    },
    params: {
      rho: index.params.rho,
      theta: index.params.theta,
      budget: index.params.budget,
      retarget: index.params.retarget,
    },
    split: null,
    seed: 1,
    minutes_per_move: index.minutes_per_move,
    stress: { extra_orders: 0, scan_loss: 0, block_days: 0 },
  }));

  useEffect(
    () =>
      engine.listen((reply) => {
        if (reply.type === "status") setStatus(reply.message);
        else if (reply.type === "progress")
          setProgress({ policy: reply.policy, done: reply.done, total: reply.total });
      }),
    [],
  );

  const fullWarehouse = { ...index.warehouse, ...settings.warehouse };
  const engineWarehouse = useMemo(
    () => (usePlan ? withLabels(floor) : settings.warehouse),
    [usePlan, floor, settings.warehouse],
  );
  const slotNames = useMemo(() => {
    if (usePlan) return generateLabels(floor);
    const meta = { ...index.warehouse, ...settings.warehouse };
    return Array.from({ length: slotCount(meta) }, (_, s) => label(meta, s));
  }, [usePlan, floor, index.warehouse, settings.warehouse]);
  const locKey = locations
    ? `${locations.name}|${locations.text.length}|${JSON.stringify(engineWarehouse)}|${check ? "orders" : ""}`
    : "";
  const locationsCheck = locCheck?.key === locKey ? locCheck.check : null;
  const locationsError = locError?.key === locKey ? locError.message : null;

  useEffect(() => {
    if (!locations) return;
    let active = true;
    const key = locKey;
    engine
      .init()
      .then(() =>
        engine.request<LocationsCheck>({
          type: "locations",
          text: locations.text,
          warehouse: engineWarehouse,
        }),
      )
      .then(
        (found) => active && setLocCheck({ key, check: found }),
        (e: Error) => active && setLocError({ key, message: e.message }),
      );
    return () => {
      active = false;
    };
  }, [locations, engineWarehouse, locKey]);
  const slots = usePlan ? planInfo.slots : slotCount(fullWarehouse);
  const planProblem = usePlan && planInfo.problems.length ? planInfo.problems[0] : null;
  const report = check?.report;
  const fits = report ? report.skus <= slots : true;
  const days = check?.days ?? [];
  const w = settings.warehouse;
  const updateWarehouse = (patch: Partial<RectangleSpec>) =>
    setSettings({ ...settings, warehouse: { ...w, ...patch } });

  async function runCheck(next: Mapping, first: boolean): Promise<CheckResult | null> {
    setError(null);
    setStage("loading");
    setStatus("Checking your rows");
    try {
      const found = await engine.request<CheckResult>({
        type: "check",
        mapping: next,
        dayfirst: first,
      });
      setCheck(found);
      setSplitIndex(Math.floor(found.days.length / 2));
      setStage("checked");
      return found;
    } catch (e) {
      setError((e as Error).message);
      setStage("mapping");
      return null;
    }
  }

  async function open(name: string, bytes: ArrayBuffer): Promise<Opened | null> {
    setError(null);
    setResult(null);
    setCheck(null);
    setStage("loading");
    setFile({ name, size: bytes.byteLength });
    try {
      await engine.init();
      setStatus("Reading your file");
      const found = await engine.request<Inspection>({ type: "inspect", name, bytes }, [bytes]);
      setInspection(found);
      const guess: Mapping = {
        order_id: found.guess.order_id ?? "",
        sku: found.guess.sku ?? "",
        date: found.guess.date ?? "",
        quantity: found.guess.quantity ?? "",
        name: found.guess.name ?? "",
      };
      setMapping(guess);
      const first = guess.date ? guessDayFirst(found, guess.date) : false;
      setDayfirst(first);
      if (guess.order_id && guess.sku && guess.date) {
        const found = await runCheck(guess, first);
        return found ? { mapping: guess, dayfirst: first, check: found } : null;
      }
      setStage("mapping");
      return null;
    } catch (e) {
      setError((e as Error).message);
      setStage("start");
      return null;
    }
  }

  async function loadSample(): Promise<Opened | null> {
    setError(null);
    setStatus("Downloading the sample (5.6 MB)");
    setStage("loading");
    try {
      const response = await fetch(dataUrl(SAMPLE_NAME));
      if (!response.ok) throw new Error(`sample download failed: ${response.status}`);
      return await open(SAMPLE_NAME, await response.arrayBuffer());
    } catch (e) {
      setError((e as Error).message);
      setStage("start");
      return null;
    }
  }

  async function runSample() {
    const opened = await loadSample();
    if (!opened || opened.check.report.skus > slots || opened.check.days.length < 2) return;
    const middle = opened.check.days[Math.floor(opened.check.days.length / 2)];
    await run(opened.mapping, opened.dayfirst, middle);
  }

  async function run(
    useMapping: Mapping | null = mapping,
    useDayfirst: boolean = dayfirst,
    split: string | null = days[splitIndex] ?? null,
  ) {
    if (!useMapping) return;
    setError(null);
    setStage("running");
    setProgress(null);
    try {
      const found = await engine.request<RunResult>({
        type: "run",
        mapping: useMapping,
        dayfirst: useDayfirst,
        settings: {
          ...settings,
          warehouse: engineWarehouse,
          split,
          locations: locations?.text ?? null,
        },
      });
      setResult(found);
      setStage("done");
      requestAnimationFrame(() =>
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (e) {
      setError((e as Error).message);
      setStage("checked");
    }
  }

  const progressPct = useMemo(() => {
    if (!progress) return 0;
    const policies = locations
      ? ["current", "static", "quarterly", "scentra"]
      : ["static", "quarterly", "scentra"];
    const order = policies.indexOf(progress.policy);
    return Math.round((100 * (order + progress.done / progress.total)) / policies.length);
  }, [progress, locations]);

  const busy = stage === "loading" || stage === "running";
  const ready =
    !!report &&
    fits &&
    days.length >= 2 &&
    report.rows_kept > 0 &&
    !planProblem &&
    !(locations && (locationsError || !locationsCheck));
  const blocker = planProblem
    ? `Floor plan: ${planProblem}`
    : locations && locationsError
      ? `Locations file: ${locationsError}`
      : !file
        ? "Load an order file or run on the sample"
        : stage === "mapping"
          ? "Match the columns in step 2, then check rows"
          : report && !fits
            ? `${int(report.skus)} products need more than ${int(slots)} slots: enlarge step 1`
            : report && report.rows_kept === 0
              ? "No usable rows: check the column mapping"
              : report && days.length < 2
                ? "Need at least two picking days"
                : null;

  return (
    <main className="main">
      {orderGuide && (
        <FileGuide
          title="Use your own order file"
          intro={
            <>
              One row per product per order: which order it belongs to, the product, and when it was
              ordered. Your file never leaves this browser.
            </>
          }
          table={ORDER_EXAMPLE}
          columns={[
            {
              name: "Order id",
              need: "required",
              text: "Groups lines into one pick order (here: Order No)",
            },
            { name: "Product code", need: "required", text: "Your SKU or item code (Item Code)" },
            {
              name: "Date",
              need: "required",
              text: "Order date, with or without time (Order Date)",
            },
            { name: "Quantity", need: "optional", text: "Units on the line (Qty)" },
            { name: "Product name", need: "optional", text: "Shown in the move list (Item Name)" },
          ]}
          notes={
            <>
              Column names can be anything: you match them in the next step. CSV, TSV, Excel (.xlsx)
              or a .gz of a CSV all work. Rows with no order id, product or readable date, cancelled
              orders and non-positive quantities are skipped and counted in the check report. At
              least two picking days are needed. Example rows are real orders from the sample (UCI
              Online Retail II).
            </>
          }
          downloads={[
            {
              label: "Download this example",
              name: "order_lines_example.csv",
              text: toCsv(ORDER_EXAMPLE),
            },
          ]}
          accept=".csv,.tsv,.txt,.xlsx,.xls,.gz"
          chooseLabel="Choose order file"
          onClose={() => setOrderGuide(false)}
          onFile={async (chosen) => {
            if (chosen.size > LARGE_FILE)
              setError(
                `This file is ${(chosen.size / 1024 / 1024).toFixed(0)} MB; files this large may be slow in a browser.`,
              );
            await open(chosen.name, await chosen.arrayBuffer());
          }}
        />
      )}
      {drawing && (
        <FloorPlanEditor
          initial={floor ?? fromRectangle(w)}
          onCancel={() => setDrawing(false)}
          onDone={(next) => {
            setFloor(next);
            setShape("plan");
            setDrawing(false);
          }}
        />
      )}
      {!file && (
        <section
          className="card quickstart"
          aria-labelledby="quickstart-title"
          data-tip="run-quickstart"
        >
          <div style={{ flex: "1 1 420px", minWidth: 0 }}>
            <h1 id="quickstart-title">Try Scentra in about a minute</h1>
            <p className="sub">
              Replay orders three ways and compare the walking. Nothing leaves this browser.
            </p>
          </div>
          <div className="quickstart-actions">
            <button
              type="button"
              className={`btn btn-primary btn-large${busy ? "" : " btn-glow"}`}
              disabled={busy}
              onClick={runSample}
            >
              Run on sample data
            </button>
            <button
              type="button"
              className="btn btn-large"
              disabled={busy}
              onClick={() => setOrderGuide(true)}
            >
              Use my own order file
            </button>
            <More summary="About the sample">
              12 months of real orders from UCI Online Retail II. To use your own layout, set step 1
              first.
            </More>
          </div>
        </section>
      )}
      <div className="row">
        <div
          style={{
            flex: "1 1 460px",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <Step
            n={1}
            title="Your warehouse"
            aside={<span className="muted">{int(slots)} pick slots</span>}
          >
            <div className="seg shape-switch" role="group" aria-label="Warehouse shape">
              <button
                type="button"
                aria-pressed={shape === "rectangle"}
                onClick={() => setShape("rectangle")}
              >
                Rectangle
              </button>
              <button
                type="button"
                aria-pressed={shape === "plan"}
                data-tip="run-shape"
                onClick={() => {
                  setShape("plan");
                  if (!floor) {
                    setFloor(fromRectangle(w));
                    setDrawing(true);
                  }
                }}
              >
                Any shape · draw it
              </button>
            </div>
            {usePlan ? (
              <div className="plan-summary">
                <div>
                  <strong>{floor.name}</strong>
                  <span className="muted">
                    {(floor.rows[0].length * floor.cell_size).toFixed(0)} m ×{" "}
                    {(floor.rows.length * floor.cell_size).toFixed(0)} m · {int(planInfo.racks)}{" "}
                    bays × {floor.levels} levels · farthest rack{" "}
                    {planInfo.farthestMetres.toFixed(0)} m
                  </span>
                  {planProblem && <span className="drawer-problems">{planProblem}</span>}
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => setDrawing(true)}
                >
                  Open the drawer
                </button>
              </div>
            ) : null}
            <div
              style={{
                display: usePlan ? "none" : "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                gap: "10px 12px",
              }}
            >
              <NumberField
                label="Aisles"
                value={w.aisles}
                min={1}
                max={60}
                onChange={(v) => updateWarehouse({ aisles: Math.round(v) })}
              />
              <NumberField
                label="Bays per aisle"
                value={w.bays}
                min={1}
                max={80}
                onChange={(v) => updateWarehouse({ bays: Math.round(v) })}
              />
              <NumberField
                label="Shelf levels"
                value={w.levels}
                min={1}
                max={8}
                onChange={(v) => updateWarehouse({ levels: Math.round(v) })}
              />
              <NumberField
                label="Aisle spacing (m)"
                value={w.aisle_pitch}
                min={1}
                max={10}
                step={0.1}
                onChange={(v) => updateWarehouse({ aisle_pitch: v })}
              />
              <NumberField
                label="Bay width (m)"
                value={w.bay_width}
                min={0.5}
                max={5}
                step={0.1}
                onChange={(v) => updateWarehouse({ bay_width: v })}
              />
              <NumberField
                label="Minutes per move"
                value={settings.minutes_per_move}
                min={1}
                max={60}
                onChange={(v) => setSettings({ ...settings, minutes_per_move: v })}
              />
            </div>
            {usePlan && (
              <div style={{ maxWidth: 200 }}>
                <NumberField
                  label="Minutes per move"
                  value={settings.minutes_per_move}
                  min={1}
                  max={60}
                  onChange={(v) => setSettings({ ...settings, minutes_per_move: v })}
                />
              </div>
            )}
            <div
              style={{
                display: usePlan ? "none" : "flex",
                flexWrap: "wrap",
                gap: "10px 22px",
                alignItems: "center",
                fontSize: 12.5,
                color: "#5b5e66",
              }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                Racks
                <span className="seg" role="group" aria-label="Racks per aisle">
                  <button
                    type="button"
                    aria-pressed={w.sides === 2}
                    onClick={() => updateWarehouse({ sides: 2 })}
                  >
                    Both sides
                  </button>
                  <button
                    type="button"
                    aria-pressed={w.sides === 1}
                    onClick={() => updateWarehouse({ sides: 1 })}
                  >
                    One side
                  </button>
                </span>
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                Dispatch
                <span className="seg" role="group" aria-label="Dispatch position">
                  {(["left", "centre", "right"] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={w.dispatch === d}
                      onClick={() => updateWarehouse({ dispatch: d })}
                    >
                      {d[0].toUpperCase() + d.slice(1)}
                    </button>
                  ))}
                </span>
              </span>
            </div>
            {result &&
              (usePlan ? (
                <PlanPreview plan={floor} maxHeight={220} />
              ) : (
                <WarehousePreview w={fullWarehouse} maxHeight={220} />
              ))}
            <More summary="Assumptions">
              Walking speed {index.walking_speed_mps} m/s and minutes per move are assumptions.
              Rectangle: parallel aisles, one dispatch point, S-shape picking routes. Drawn plans:
              pickers walk the shortest way along the drawn aisles and pick each order by going to
              the nearest next pick, starting and ending at the nearest dispatch point.
            </More>
          </Step>

          <Step n={2} title="Order lines" aside={<span className="chip chip-warn">required</span>}>
            <div
              style={{
                border: "1.5px dashed #c9c8c2",
                borderRadius: 10,
                padding: "14px 16px",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "10px 14px",
              }}
            >
              <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: 14,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {file ? file.name : "No file yet"}
                </div>
                <div className="sub" style={{ margin: 0 }}>
                  {file
                    ? `${(file.size / 1024 / 1024).toFixed(1)} MB · never uploaded`
                    : "CSV or Excel, one row per product per order"}
                </div>
              </div>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => setOrderGuide(true)}
              >
                Choose file
              </button>
              <button type="button" className="btn" disabled={busy} onClick={() => loadSample()}>
                Use sample data
              </button>
            </div>
            {stage === "loading" && (
              <div className="notice" role="status">
                {status}…
                {status.startsWith("Loading Python") ? " (about 25 MB, first time only)" : ""}
              </div>
            )}
            {inspection && mapping && (
              <>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Match your columns</div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                    gap: "8px 12px",
                  }}
                >
                  {FIELDS.map((f) => (
                    <label key={f.key} className="field">
                      {f.label}
                      <select
                        value={mapping[f.key] ?? ""}
                        onChange={(event) =>
                          setMapping({ ...mapping, [f.key]: event.target.value })
                        }
                      >
                        <option value="">{f.required ? "Choose a column" : "Not used"}</option>
                        {inspection.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5 }}>
                  <input
                    type="checkbox"
                    checked={dayfirst}
                    onChange={(event) => setDayfirst(event.target.checked)}
                    style={{ width: 18, height: 18 }}
                  />
                  Dates are written day first (31/12/2025)
                </label>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !mapping.order_id || !mapping.sku || !mapping.date}
                  onClick={() => runCheck(mapping, dayfirst)}
                  style={{ alignSelf: "flex-start" }}
                >
                  Check rows
                </button>
              </>
            )}
            {report && (
              <div
                style={{
                  background: "#f7f7f5",
                  border: "1px solid #ecebe7",
                  borderRadius: 10,
                  padding: "14px 16px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700 }}>Check report</div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                    gap: 8,
                  }}
                >
                  {[
                    [int(report.rows_read), "rows read"],
                    [int(report.rows_kept), "rows kept"],
                    [int(report.orders), "orders"],
                    [int(report.skus), "products"],
                    [int(report.days), "picking days"],
                    [int(report.rows_read - report.rows_kept), "rows skipped"],
                  ].map(([value, text]) => (
                    <div key={text}>
                      <div style={{ fontSize: 18, fontWeight: 700 }}>{value}</div>
                      <div className="muted">{text}</div>
                    </div>
                  ))}
                </div>
                {report.first_day && (
                  <div className="muted">
                    Period {shortDate(report.first_day)} to{" "}
                    {report.last_day ? shortDate(report.last_day) : ""}
                  </div>
                )}
                {Object.entries(report.skipped)
                  .filter(([, n]) => n > 0)
                  .map(([reason, n]) => (
                    <div
                      key={reason}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 12,
                        fontSize: 13,
                      }}
                    >
                      <span>Skipped: {reason}</span>
                      <strong>{int(n)}</strong>
                    </div>
                  ))}
                {report.warnings.map((warning) => (
                  <div key={warning} style={{ fontSize: 13, color: "#8a4b00" }}>
                    {warning}
                  </div>
                ))}
                <div style={{ fontSize: 13, fontWeight: 600, color: fits ? "#0f7a3d" : "#b42318" }}>
                  {fits
                    ? `${int(report.skus)} products fit in ${int(slots)} slots`
                    : `${int(report.skus)} products do not fit in ${int(slots)} slots: add aisles, bays or levels`}
                </div>
              </div>
            )}
          </Step>

          <Step n={3} title="Where products are now" aside={<span className="chip">optional</span>}>
            <LocationsStep
              labels={slotNames}
              value={locations}
              check={locationsCheck}
              checking={!!locations && !locationsCheck && !locationsError}
              error={locationsError}
              busy={busy}
              onChoose={(next) => {
                setLocations(next);
                setResult(null);
              }}
              onClear={() => {
                setLocations(null);
                setResult(null);
              }}
            />
          </Step>

          <details className="card advanced" data-tip="run-settings">
            <summary>
              <span className="badge-num">4</span>
              <span className="advanced-title">Settings</span>
              <span className="muted">optional · periods, planner, stress tests</span>
            </summary>
            <div className="advanced-body">
              {days.length > 1 ? (
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                    <span>Learn from</span>
                    <span>Test on</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={days.length - 1}
                    value={splitIndex}
                    aria-label="First test day"
                    onChange={(event) => setSplitIndex(Number(event.target.value))}
                    style={{ width: "100%", margin: "8px 0", accentColor: "#2a78d6" }}
                  />
                  <div
                    style={{ display: "flex", justifyContent: "space-between", gap: 10 }}
                    className="muted"
                  >
                    <span>
                      {shortDate(days[0])} – {shortDate(days[splitIndex - 1])} · {splitIndex} days
                    </span>
                    <span style={{ textAlign: "right" }}>
                      {shortDate(days[splitIndex])} – {shortDate(days[days.length - 1])} ·{" "}
                      {days.length - splitIndex} days
                    </span>
                  </div>
                </div>
              ) : (
                <p className="sub" style={{ margin: 0 }}>
                  Load orders to choose the learning and test periods.
                </p>
              )}
              <div className="notice" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontWeight: 700 }}>Planner (tuned on year 1 of the sample)</div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))",
                    gap: 10,
                  }}
                >
                  <NumberField
                    label="Moves per night (K)"
                    value={settings.params.budget}
                    min={0}
                    max={200}
                    onChange={(v) =>
                      setSettings({
                        ...settings,
                        params: { ...settings.params, budget: Math.round(v) },
                      })
                    }
                  />
                  <NumberField
                    label="Fade rate (ρ)"
                    value={settings.params.rho}
                    min={0.001}
                    max={0.5}
                    step={0.01}
                    onChange={(v) =>
                      setSettings({ ...settings, params: { ...settings.params, rho: v } })
                    }
                  />
                  <NumberField
                    label="Threshold (θ)"
                    value={settings.params.theta}
                    min={0}
                    max={5}
                    step={0.25}
                    onChange={(v) =>
                      setSettings({ ...settings, params: { ...settings.params, theta: v } })
                    }
                  />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5 }}>
                  <input
                    type="checkbox"
                    checked={settings.params.retarget}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        params: { ...settings.params, retarget: event.target.checked },
                      })
                    }
                    style={{ width: 18, height: 18 }}
                  />
                  Re-target when a slot is already taken tonight
                </label>
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
                  Stress tests <span className="muted">(synthetic, labelled)</span>
                </div>
                {[
                  { key: "extra_orders", label: "+30% more orders", on: 0.3 },
                  { key: "scan_loss", label: "Missing scans: drop 20% of scan records", on: 0.2 },
                  {
                    key: "block_days",
                    label: "Block the 10 bays nearest dispatch for 14 days",
                    on: 14,
                  },
                ].map((option) => {
                  const key = option.key as keyof RunSettings["stress"];
                  return (
                    <label
                      key={key}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        minHeight: 40,
                        fontSize: 14,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={settings.stress[key] > 0}
                        onChange={(event) =>
                          setSettings({
                            ...settings,
                            stress: {
                              ...settings.stress,
                              [key]: event.target.checked ? option.on : 0,
                            },
                          })
                        }
                        style={{ width: 18, height: 18 }}
                      />
                      {option.label}
                    </label>
                  );
                })}
              </div>
            </div>
          </details>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
        </div>

        <div
          ref={resultsRef}
          style={{
            flex: "999 1 620px",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 12,
            scrollMarginTop: 80,
          }}
        >
          {result && file ? (
            <>
              <Results result={result} fileName={file.name} />
              {mapping && (
                <SaveProfile
                  fileName={file.name}
                  mapping={mapping}
                  dayfirst={dayfirst}
                  warehouse={engineWarehouse}
                  params={settings.params}
                  minutesPerMove={settings.minutes_per_move}
                  locations={locations}
                  disabled={busy}
                />
              )}
              <NextSteps />
            </>
          ) : (
            <section
              className="card preview-card"
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
              aria-labelledby="plan-title"
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <h2 id="plan-title">{usePlan ? floor.name : "Your warehouse from above"}</h2>
                {usePlan ? (
                  <button type="button" className="btn" onClick={() => setDrawing(true)}>
                    Edit in the drawer
                  </button>
                ) : (
                  <span className="muted">{int(slots)} pick slots</span>
                )}
              </div>
              {usePlan ? <PlanPreview plan={floor} /> : <WarehousePreview w={fullWarehouse} />}
              <p className="sub" style={{ margin: 0, fontSize: 14 }}>
                Scentra keeps the busiest products in the dark bays, nearest dispatch.
              </p>
            </section>
          )}
        </div>
      </div>
      <div className="actionbar" role="region" aria-label="Run" data-tip="run-action">
        <ol className="actionbar-steps">
          <li data-done="true">
            <strong>Warehouse</strong> {int(slots)} slots
          </li>
          <li data-done={report ? "true" : "false"}>
            <strong>Orders</strong>{" "}
            {report ? `${int(report.orders)} orders · ${int(report.skus)} products` : "not loaded"}
          </li>
          <li data-done={result ? "true" : "false"}>
            <strong>Results</strong> {result ? "ready" : "not run"}
          </li>
        </ol>
        <div className="actionbar-status" role="status">
          {stage === "running" ? (
            <>
              <span>
                Replaying {progress ? POLICY_NAMES[progress.policy as Policy] : "orders"}…{" "}
                {progressPct}%
              </span>
              <span className="bar">
                <span style={{ width: `${progressPct}%` }} />
              </span>
            </>
          ) : stage === "loading" ? (
            <span>{status}…</span>
          ) : result && stage === "done" ? (
            (() => {
              const scentra = result.summary.find((s) => s.policy === "scentra")!;
              return (
                <span>
                  Scentra walks {Math.abs(scentra.walking_saved_pct).toFixed(1)}%{" "}
                  {scentra.walking_saved_pct >= 0 ? "less" : "more"} than{" "}
                  {baselineName(result.baseline)} (simulated)
                </span>
              );
            })()
          ) : (
            <span className={blocker ? "muted" : undefined}>{blocker ?? "Ready to run"}</span>
          )}
        </div>
        <div className="actionbar-buttons">
          {!file ? (
            <button
              type="button"
              className="btn btn-primary btn-large"
              disabled={busy}
              onClick={runSample}
            >
              Run on sample data
            </button>
          ) : (
            <button
              type="button"
              className={`btn btn-large ${result ? "" : "btn-primary"}`}
              disabled={busy || !ready}
              onClick={() => run()}
            >
              {stage === "running" ? "Running…" : result ? "Run again" : "Run simulation"}
            </button>
          )}
          {result && (
            <a
              className="btn btn-primary btn-large"
              href="#next-steps"
              onClick={(event) => {
                event.preventDefault();
                document
                  .getElementById("next-steps")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              What to look at next
            </a>
          )}
        </div>
      </div>
    </main>
  );
}
