import { useMemo, useState } from "react";
import { AnimatedNumber, More } from "../components/Motion";
import type { Index } from "../data";
import { int, signed } from "../lib/format";
import { BUDGETS, niceTicks, recommend, rowsFor } from "../lib/whatif";

const RHOS = [0.01, 0.02, 0.05, 0.1];
const THETAS = [0.25, 0.5, 1.0];
const X = BUDGETS.map((_, i) => 104 + i * 111.2);
const TOP = 24;
const BOTTOM = 330;

export default function WhatIfTab({ index }: { index: Index }) {
  const whatif = index.whatif;
  const measured = whatif.lines_per_day;
  const [minutes, setMinutes] = useState(index.minutes_per_move);
  const [lines, setLines] = useState(measured);
  const [rhoIndex, setRhoIndex] = useState(Math.max(0, RHOS.indexOf(index.params.rho)));
  const [thetaIndex, setThetaIndex] = useState(Math.max(0, THETAS.indexOf(index.params.theta)));
  const rho = RHOS[rhoIndex];
  const theta = THETAS[thetaIndex];
  const scale = lines / measured;

  const { rows, series, ticks, y } = useMemo(() => {
    const rows = rowsFor(whatif.grid, rho, theta, minutes, scale);
    const series = {
      selected: rows.map((r) => r.net),
      two: rowsFor(whatif.grid, rho, theta, 2, scale).map((r) => r.net),
      ten: rowsFor(whatif.grid, rho, theta, 10, scale).map((r) => r.net),
    };
    const ticks = niceTicks([...series.selected, ...series.two, ...series.ten]);
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const y = (v: number) => BOTTOM - ((v - lo) / (hi - lo)) * (BOTTOM - TOP);
    return { rows, series, ticks, y };
  }, [whatif.grid, rho, theta, minutes, scale]);

  const rec = recommend(rows);
  const chosenIndex = rec.chosen ? rows.findIndex((r) => r.K === rec.chosen?.K) : -1;
  const pct = (walk: number) => (100 * (1 - walk / whatif.static_walk_m)).toFixed(1);
  const points = (values: number[]) =>
    values.map((v, i) => `${i ? "L" : "M"}${X[i]} ${y(v).toFixed(1)}`).join("");
  const quarterlyNet = whatif.quarterly.saved_h * scale - (whatif.quarterly.moves * minutes) / 60;
  const halfLife = Math.log(0.5) / Math.log(1 - rho);

  let text: string;
  if (!rec.chosen) {
    text = `At ${minutes} min per move no budget pays back. The best, K = ${rec.best.K}, nets ${signed(rec.best.net)} h per year.`;
  } else if (rec.tied) {
    text = `Net ${signed(rec.chosen.net)} h per year and \u2212${pct(rec.chosen.walk)}% walking. K = ${rec.best.K} nets ${signed(rec.best.net)} h, within 2%, but saves less walking (\u2212${pct(rec.best.walk)}%), so the tie goes to K = ${rec.chosen.K}.`;
  } else {
    text = `Net ${signed(rec.chosen.net)} h per year and \u2212${pct(rec.chosen.walk)}% walking, the highest net labour of the budgets tested.`;
  }

  const slider = (
    id: string,
    labelText: string,
    value: string,
    input: React.ReactNode,
    hint: string,
  ) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15 }}>
        <label htmlFor={id}>{labelText}</label>
        <strong style={{ fontVariantNumeric: "tabular-nums" }}>{value}</strong>
      </div>
      {input}
      <div className="sub" style={{ margin: 0 }}>
        {hint}
      </div>
    </div>
  );

  return (
    <main className="main">
      <div className="row" style={{ alignItems: "stretch" }}>
        <section
          className="card"
          style={{
            flex: "1 1 280px",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 22,
          }}
          aria-label="Site settings"
          data-tip="wi-settings"
        >
          <h2>Site settings</h2>
          {slider(
            "wi-mpm",
            "Minutes per move",
            String(minutes),
            <input
              id="wi-mpm"
              type="range"
              min={1}
              max={20}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              style={{ accentColor: "#14171c" }}
            />,
            "Assumption",
          )}
          {slider(
            "wi-lines",
            "Order lines per day",
            `${lines === measured ? "" : "\u2248"}${int(lines)}`,
            <input
              id="wi-lines"
              type="range"
              min={400}
              max={6000}
              step={8}
              value={lines}
              onChange={(e) => setLines(Number(e.target.value))}
              style={{ accentColor: "#14171c" }}
            />,
            `Measured: ${int(measured)} a day`,
          )}
          {slider(
            "wi-rho",
            "Fade rate (ρ)",
            String(rho),
            <input
              id="wi-rho"
              type="range"
              min={0}
              max={3}
              value={rhoIndex}
              onChange={(e) => setRhoIndex(Number(e.target.value))}
              style={{ accentColor: "#14171c" }}
            />,
            `Trails halve in ≈ ${Math.round(halfLife)} days`,
          )}
          {slider(
            "wi-theta",
            "Threshold (θ)",
            String(theta),
            <input
              id="wi-theta"
              type="range"
              min={0}
              max={2}
              value={thetaIndex}
              onChange={(e) => setThetaIndex(Number(e.target.value))}
              style={{ accentColor: "#14171c" }}
            />,
            `Swap only if ${1 + theta}× busier`,
          )}
          <More summary="About these settings">
            Means of {whatif.seeds.length} seeds on the test year, re-targeting planner. Fade rate
            grid {RHOS.join(", ")}; threshold grid {THETAS.join(", ")}. Walking saved scales with
            order volume; move labour does not (assumption). To re-run on your own orders, use the
            Run tab.
          </More>
        </section>
        <section
          className="card"
          style={{
            flex: "999 1 520px",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
          aria-label="Net labour saved versus moves per night"
          data-tip="wi-chart"
        >
          <div>
            <h2>Net labour saved vs moves per night</h2>
            <p className="sub">Hours per year vs a static layout</p>
          </div>
          <svg
            viewBox="0 0 720 380"
            role="img"
            aria-label={`Net labour hours by moves per night at 2, ${minutes} and 10 minutes per move`}
            style={{ width: "100%", height: "auto", maxHeight: 400 }}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={64}
                  x2={700}
                  y1={y(t)}
                  y2={y(t)}
                  stroke={t === 0 ? "#8a8d94" : "#ecebe7"}
                  strokeWidth={t === 0 ? 1.2 : 1}
                />
                <text x={54} y={y(t) + 4} fontSize={12} fill="#5b5e66" textAnchor="end">
                  {t === 0 ? "0" : signed(t)}
                </text>
              </g>
            ))}
            <text x={112} y={y(0) - 7} fontSize={12} fill="#5b5e66">
              break-even
            </text>
            <path
              className="morph"
              d={points(series.two)}
              fill="none"
              stroke="#8a8d94"
              strokeWidth={1.8}
              strokeDasharray="6 5"
            />
            <path
              className="morph"
              d={points(series.ten)}
              fill="none"
              stroke="#8a8d94"
              strokeWidth={1.8}
            />
            <path
              className="morph"
              d={points(series.selected)}
              fill="none"
              stroke="#2a78d6"
              strokeWidth={3}
              strokeLinejoin="round"
            />
            {series.selected.map((v, i) => (
              <circle
                key={i}
                className="morph"
                cx={X[i]}
                cy={y(v)}
                r={i === chosenIndex ? 8 : 5}
                fill={i === chosenIndex ? "#2a78d6" : "#ffffff"}
                stroke="#2a78d6"
                strokeWidth={2.5}
              />
            ))}
            {chosenIndex >= 0 && (
              <text
                x={X[chosenIndex]}
                y={y(series.selected[chosenIndex]) - 16}
                fontSize={14}
                fontWeight={700}
                textAnchor="middle"
                fill="#14171c"
              >
                {signed(series.selected[chosenIndex])} h
              </text>
            )}
            {BUDGETS.map((k, i) => (
              <text key={k} x={X[i]} y={366} fontSize={13} fill="#5b5e66" textAnchor="middle">
                K = {k}
              </text>
            ))}
          </svg>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "8px 22px",
              fontSize: 13,
              color: "#5b5e66",
            }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ width: 24, height: 3, background: "#2a78d6", borderRadius: 2 }} />
              {minutes} min per move (this site)
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <svg width="24" height="4" aria-hidden="true">
                <line
                  x1="0"
                  y1="2"
                  x2="24"
                  y2="2"
                  stroke="#8a8d94"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                />
              </svg>
              2 min per move
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ width: 24, height: 2, background: "#8a8d94" }} />
              10 min per move
            </span>
          </div>
          <More summary="Is this tuned on the test year?">
            This grid is measured on the test year itself, so it is in-sample. The settings used
            everywhere else were tuned on year 1 only (Tests, T2).
          </More>
        </section>
        <div
          style={{
            flex: "1 1 100%",
            minWidth: 0,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "stretch",
            gap: 22,
          }}
        >
          <section
            className="notice"
            style={{ flex: "1 1 320px", padding: "24px 28px" }}
            aria-label="Recommendation"
            data-tip="wi-rec"
          >
            <div style={{ fontSize: 13, fontWeight: 600, color: "#1c5cab" }}>Recommended</div>
            <div className="metric" style={{ fontSize: 34, marginTop: 4 }}>
              {rec.chosen ? `K = ${rec.chosen.K}` : "Stay static"}
              {rec.chosen && <small style={{ color: "#1c5cab" }}> moves per night</small>}
            </div>
            {rec.chosen && (
              <div style={{ marginTop: 6, fontSize: 15, fontWeight: 600 }}>
                <AnimatedNumber value={rec.chosen.net} format={(v) => signed(v)} /> h net per year
              </div>
            )}
            <More summary="Why this budget">{text}</More>
          </section>
          <section
            className="card"
            style={{ flex: "2 1 520px", minWidth: 0 }}
            aria-label="Results by move budget"
          >
            <table className="table">
              <thead>
                <tr>
                  <th>K</th>
                  <th>Walk / order</th>
                  <th>Moves / yr</th>
                  <th style={{ textAlign: "right" }}>Net h ({minutes} min)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.K}
                    style={{
                      background: rec.chosen?.K === r.K ? "#eef5fd" : undefined,
                      fontWeight: rec.chosen?.K === r.K ? 700 : 400,
                    }}
                  >
                    <td>{r.K}</td>
                    <td>{r.walk.toFixed(1)} m</td>
                    <td>{int(r.moves)}</td>
                    <td style={{ textAlign: "right", color: r.net < 0 ? "#b42318" : undefined }}>
                      {signed(r.net)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="sub" style={{ marginTop: 12 }}>
              Quarterly full re-slot: {whatif.quarterly.walk_m.toFixed(1)} m,{" "}
              {int(whatif.quarterly.moves)} moves, net {signed(quarterlyNet)} h
            </p>
            <p className="sub">
              Static layout: {whatif.static_walk_m.toFixed(1)} m per order, 0 moves
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
