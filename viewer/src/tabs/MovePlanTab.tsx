import { useState } from "react";
import { RampStrip } from "../components/Legend";
import { More } from "../components/Motion";
import WarehouseMap, { mapBounds } from "../components/WarehouseMap";
import type { Index, Move, WarehouseMeta } from "../data";
import { slotAt } from "../lib/layout";
import { useDay } from "../useDay";

function Arrows({ w, moves }: { w: WarehouseMeta; moves: Move[] }) {
  const { top } = mapBounds(w);
  return (
    <>
      {moves.map((m) => {
        const from = slotAt(w, m.from_slot);
        const to = slotAt(w, m.to_slot);
        const x1 = from.x,
          y1 = top - from.y,
          x2 = to.x,
          y2 = top - to.y;
        const len = Math.hypot(x2 - x1, y2 - y1) || 1;
        const ux = (x2 - x1) / len,
          uy = (y2 - y1) / len;
        const tipX = x2 - ux * 0.4,
          tipY = y2 - uy * 0.4;
        const baseX = tipX - ux * 1.8,
          baseY = tipY - uy * 1.8;
        return (
          <g
            key={`${m.n}-${m.sku}`}
            className="arrow-in"
            style={{ animationDelay: `${m.n * 90}ms` }}
          >
            <line
              x1={x1 + ux * 1.2}
              y1={y1 + uy * 1.2}
              x2={baseX}
              y2={baseY}
              stroke="#14171c"
              strokeWidth={0.35}
              strokeLinecap="round"
            />
            <path
              d={`M${baseX - uy * 0.8} ${baseY + ux * 0.8}L${tipX} ${tipY}L${baseX + uy * 0.8} ${baseY - ux * 0.8}Z`}
              fill="#14171c"
            />
            <circle cx={x1} cy={y1} r={1.3} fill="#14171c" stroke="#ffffff" strokeWidth={0.3} />
            <text
              x={x1}
              y={y1 + 0.5}
              fontSize={1.4}
              fontWeight={700}
              fill="#ffffff"
              textAnchor="middle"
            >
              {m.n}
            </text>
          </g>
        );
      })}
    </>
  );
}

function Status({
  approved,
  scanned,
  onToggle,
  n,
}: {
  approved: boolean;
  scanned: boolean;
  onToggle: () => void;
  n: number;
}) {
  if (!approved)
    return (
      <span className="chip" style={{ background: "#f0efec", color: "#5b5e66", borderRadius: 6 }}>
        Awaiting approval
      </span>
    );
  return (
    <button
      type="button"
      className="btn"
      onClick={onToggle}
      aria-label={scanned ? `Undo scan of move ${n}` : `Mark move ${n} as scanned`}
      style={{
        border: 0,
        background: scanned ? "#e3f4ea" : "#e3effc",
        color: scanned ? "#0f7a3d" : "#1c5cab",
        minHeight: 40,
      }}
    >
      {scanned ? "Scanned" : "Ready"}
    </button>
  );
}

export default function MovePlanTab({ index, date }: { index: Index; date: string }) {
  const { day, error } = useDay(date);
  const [workflow, setWorkflow] = useState<{ date: string; approved: boolean; scanned: number[] }>({
    date,
    approved: false,
    scanned: [],
  });
  if (error)
    return (
      <main className="main">
        <div className="error">{error}</div>
      </main>
    );
  if (!day) return <main className="main muted">Loading {date}…</main>;
  const state = workflow.date === date ? workflow : { date, approved: false, scanned: [] };
  const w = index.warehouse;
  const p = index.params;
  const moves = day.moves;
  const total = moves.reduce((sum, m) => sum + m.cost, 0);
  const swaps = moves.filter((m) => m.partner_sku);
  const ratios = swaps.map((m) => m.trail / (m.partner_trail ?? 1));
  const minRatio = ratios.length ? Math.min(...ratios) : null;
  const products = moves.flatMap((m) => (m.partner_sku ? [m.sku, m.partner_sku] : [m.sku]));
  const distinct = new Set(products).size;
  const checks = [
    { ok: total <= p.budget, text: `Within tonight's budget: ${total} of ${p.budget} moves` },
    {
      ok: minRatio === null || minRatio > 1 + p.theta,
      text:
        minRatio === null
          ? "No swaps tonight, only moves into empty slots"
          : `Every swap clears the threshold: moving trail > ${1 + p.theta} × partner's trail (lowest ${minRatio.toFixed(2)}×)`,
    },
    {
      ok: distinct === products.length,
      text: `No product moves twice tonight (${distinct} different products)`,
    },
  ];
  const toggle = (n: number) =>
    setWorkflow({
      ...state,
      scanned: state.scanned.includes(n)
        ? state.scanned.filter((x) => x !== n)
        : [...state.scanned, n],
    });
  return (
    <main className="main">
      <div className="row" style={{ alignItems: "stretch" }}>
        <section
          className="card grow"
          style={{ display: "flex", flexDirection: "column", gap: 18 }}
          aria-label="Tonight's move plan"
        >
          <div
            style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12 }}
          >
            <div>
              <h2>Tonight's move plan</h2>
              <p className="sub">Built from today's picks</p>
            </div>
            <div className="no-print" style={{ display: "flex", gap: 10 }}>
              <button
                type="button"
                className="btn"
                onClick={() => window.print()}
                style={{ minHeight: 44 }}
              >
                Print sheet
              </button>
              {state.approved ? (
                <button
                  type="button"
                  className="btn"
                  style={{
                    minHeight: 44,
                    background: "#e3f4ea",
                    color: "#0f7a3d",
                    borderColor: "#b8e0c8",
                  }}
                  onClick={() => setWorkflow({ date, approved: false, scanned: [] })}
                >
                  Approved · reset demo
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ minHeight: 44 }}
                  disabled={moves.length === 0}
                  onClick={() => setWorkflow({ date, approved: true, scanned: [] })}
                >
                  Approve plan
                </button>
              )}
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "14px 44px" }}>
            <div>
              <div className="metric" style={{ fontSize: 34 }}>
                {total}
                <small>moves</small>
              </div>
              <div className="sub">
                {moves.length} products · budget K = {p.budget}
              </div>
            </div>
            <div>
              <div className="metric" style={{ fontSize: 34 }}>
                {total * index.minutes_per_move}
                <small>min</small>
              </div>
              <div className="sub">at {index.minutes_per_move} min per move</div>
            </div>
            <div>
              <div className="metric" style={{ fontSize: 34 }}>
                {state.approved ? state.scanned.length : 0}
                <small>of {moves.length}</small>
              </div>
              <div className="sub">moves scanned so far</div>
            </div>
          </div>
          <div className="scroll-x">
            <table className="table" style={{ minWidth: 760, fontSize: 14 }}>
              <thead>
                <tr>
                  <th>
                    <span className="sr-only">Order</span>
                  </th>
                  <th>Moving closer to dispatch</th>
                  <th>From → to</th>
                  <th>Swaps with</th>
                  <th style={{ textAlign: "center" }}>Moves</th>
                  <th style={{ textAlign: "right" }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {moves.map((m) => (
                  <tr
                    key={`${date}-${m.n}`}
                    className="row-in"
                    style={{ animationDelay: `${m.n * 50}ms` }}
                  >
                    <td>
                      <span className="badge-num">{m.n}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{m.name || m.sku}</div>
                      <div className="sub" style={{ margin: 0 }}>
                        trail {m.trail.toFixed(1)}
                      </div>
                    </td>
                    <td style={{ whiteSpace: "nowrap", color: "#5b5e66" }}>
                      {m.from.slice(0, 7)} →{" "}
                      <strong style={{ color: "#14171c" }}>{m.to.slice(0, 7)}</strong>
                    </td>
                    <td>
                      {m.partner_sku ? (
                        <>
                          <div>{m.partner_name || m.partner_sku}</div>
                          <div className="sub" style={{ margin: 0 }}>
                            trail {m.partner_trail?.toFixed(1)} · takes old slot
                          </div>
                        </>
                      ) : (
                        <span className="sub">Empty slot</span>
                      )}
                    </td>
                    <td style={{ textAlign: "center" }}>{m.cost}</td>
                    <td style={{ textAlign: "right" }}>
                      <Status
                        approved={state.approved}
                        scanned={state.scanned.includes(m.n)}
                        onToggle={() => toggle(m.n)}
                        n={m.n}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {moves.length === 0 && (
              <p className="sub">No move clears the threshold tonight, so the plan is empty.</p>
            )}
          </div>
          <div
            style={{
              borderTop: "1px solid #efeeea",
              paddingTop: 14,
              display: "flex",
              flexDirection: "column",
              gap: 8,
              fontSize: 14,
            }}
          >
            {checks.map((c) => (
              <div key={c.text} style={{ display: "flex", gap: 10 }}>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  role="img"
                  aria-label={c.ok ? "Passed" : "Failed"}
                  style={{ flex: "none", marginTop: 2 }}
                >
                  <path
                    d={c.ok ? "M3 8.5l3 3 7-7" : "M4 4l8 8M12 4l-8 8"}
                    fill="none"
                    stroke={c.ok ? "#0f7a3d" : "#b42318"}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>{c.text}</span>
              </div>
            ))}
            <More summary="About these checks">
              Checks are computed from tonight's moves. Minutes per move is an assumption. Approval
              and scan status are a demo workflow kept in this page only.
            </More>
          </div>
        </section>
        <section
          className="card side"
          style={{ flex: "1 1 420px" }}
          aria-label="Where the moves happen"
        >
          <div>
            <h2>Where the moves happen</h2>
            <p className="sub">Each arrow moves a product towards dispatch</p>
          </div>
          <WarehouseMap
            w={w}
            bins={day.trail_bins}
            faded
            label={`Warehouse map with ${moves.length} numbered move arrows`}
          >
            <Arrows key={date} w={w} moves={moves} />
          </WarehouseMap>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              fontSize: 13,
              color: "#5b5e66",
            }}
          >
            <RampStrip />
            Trail strength: cold → hot
          </div>
        </section>
      </div>
    </main>
  );
}
