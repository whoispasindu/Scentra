import { useEffect, useState } from "react";
import { loadScenarios, type Scenario, type Scenarios } from "../data";

const TYPES: Record<Scenario["type"], [string, string, string]> = {
  normal: ["Normal", "#1c5cab", "#e3effc"],
  stress: ["Stress", "#8a4b00", "#fff1dc"],
  exception: ["Exception", "#8a4b00", "#fff1dc"],
  safety: ["Safety", "#0f7a3d", "#e3f4ea"],
  tuning: ["Tuning", "#5b5e66", "#f0efec"],
  method: ["Method", "#5b5e66", "#f0efec"],
};

const FILTERS: { id: string; label: string; types: Scenario["type"][] | null }[] = [
  { id: "all", label: "All", types: null },
  { id: "normal", label: "Normal", types: ["normal"] },
  { id: "stress", label: "Stress and exceptions", types: ["stress", "exception"] },
  { id: "safety", label: "Safety and tuning", types: ["safety", "tuning"] },
  { id: "method", label: "Method", types: ["method"] },
];

function Verdict({ passed }: { passed: boolean | null }) {
  const [text, fg, bg] =
    passed === null
      ? ["REPORTED", "#5b5e66", "#f0efec"]
      : passed
        ? ["PASS", "#0f7a3d", "#e3f4ea"]
        : ["FAIL", "#b42318", "#fde8e6"];
  return (
    <span
      style={{
        marginLeft: "auto",
        fontSize: 12,
        fontWeight: 700,
        color: fg,
        background: bg,
        borderRadius: 6,
        padding: "3px 8px",
      }}
    >
      {text}
    </span>
  );
}

function Card({ s, large }: { s: Scenario; large?: boolean }) {
  const [label, fg, bg] = TYPES[s.type];
  return (
    <article className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            color: "#fff",
            background: "#14171c",
            borderRadius: 6,
            padding: "3px 8px",
          }}
        >
          {s.id}
        </span>
        <span className="chip" style={{ color: fg, background: bg }}>
          {label}
        </span>
        {s.synthetic && (
          <span className="chip" style={{ color: "#5b5e66", border: "1px solid #d6d5cf" }}>
            synthetic data, labelled
          </span>
        )}
        <Verdict passed={s.passed} />
      </div>
      <h3 style={{ margin: 0, fontSize: large ? 16 : 15 }}>{s.title}</h3>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 10 }}>
        <span className="metric" style={{ fontSize: large ? 34 : 26 }}>
          {s.headline}
        </span>
        <span className="sub" style={{ margin: 0 }}>
          {s.headline_note}
        </span>
      </div>
      <dl
        style={{
          margin: 0,
          display: "grid",
          gridTemplateColumns: `${large ? 96 : 78}px minmax(0,1fr)`,
          gap: "6px 12px",
          fontSize: 13,
          lineHeight: 1.45,
        }}
      >
        <dt className="muted" style={{ fontWeight: 600 }}>
          Input
        </dt>
        <dd style={{ margin: 0 }}>{s.input}</dd>
        <dt className="muted" style={{ fontWeight: 600 }}>
          Baseline
        </dt>
        <dd style={{ margin: 0 }}>{s.baseline}</dd>
        <dt className="muted" style={{ fontWeight: 600 }}>
          Result
        </dt>
        <dd style={{ margin: 0, fontWeight: 600 }}>{s.result}</dd>
        <dt className="muted" style={{ fontWeight: 600 }}>
          Metric
        </dt>
        <dd style={{ margin: 0 }}>{s.metric}</dd>
        {large && (
          <>
            <dt className="muted" style={{ fontWeight: 600 }}>
              Limits
            </dt>
            <dd style={{ margin: 0, color: "#5b5e66" }}>{s.limits}</dd>
          </>
        )}
      </dl>
      {!large && (
        <details style={{ fontSize: 12.5, color: "#5b5e66", lineHeight: 1.45 }}>
          <summary style={{ fontWeight: 600, minHeight: 32, cursor: "pointer" }}>Limits</summary>
          {s.limits}
        </details>
      )}
    </article>
  );
}

export default function TestsTab() {
  const [data, setData] = useState<Scenarios | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  useEffect(() => {
    loadScenarios().then(setData, (e: Error) => setError(e.message));
  }, []);
  if (error)
    return (
      <main className="main">
        <div className="error">{error}</div>
      </main>
    );
  if (!data) return <main className="main muted">Loading test results…</main>;
  const ruled = data.scenarios.filter((s) => s.passed !== null);
  const types = FILTERS.find((f) => f.id === filter)?.types;
  const shown = data.scenarios.filter((s) => !types || types.includes(s.type));
  const featured = ["N1", "X1"]
    .map((id) => data.scenarios.find((s) => s.id === id))
    .filter(Boolean) as Scenario[];
  const p = data.planner;
  return (
    <main className="main">
      <section
        className="card"
        style={{ display: "flex", flexWrap: "wrap", gap: "18px 32px", alignItems: "flex-end" }}
        aria-label="Summary"
      >
        <div style={{ flex: "1 1 420px", minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 22 }}>How Scentra holds up</h1>
          <p className="sub" style={{ fontSize: 14, lineHeight: 1.5 }}>
            Normal, stress and exception cases, each against the same baselines on the same orders.
            Every number comes from one command:{" "}
            <code
              style={{
                background: "#f3f3f1",
                borderRadius: 5,
                padding: "2px 6px",
                color: "#14171c",
              }}
            >
              python -m scentra scenarios --all
            </code>
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
          <div>
            <div className="metric" style={{ fontSize: 30, color: "#0f7a3d" }}>
              {ruled.filter((s) => s.passed).length}
              <small>of {ruled.length}</small>
            </div>
            <div className="muted">pass their rule</div>
          </div>
          <div>
            <div className="metric" style={{ fontSize: 30 }}>
              {data.seeds.length}
            </div>
            <div className="muted">seeds each</div>
          </div>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, marginTop: 6 }}>
              K {p.budget} · ρ {p.rho} · θ {p.theta}
            </div>
            <div className="muted">{p.retarget ? "re-target, " : ""}tuned on year 1 only</div>
          </div>
        </div>
      </section>
      <section
        aria-labelledby="brief"
        style={{ display: "flex", flexDirection: "column", gap: 10 }}
      >
        <h2 id="brief" style={{ margin: "6px 2px 0", fontSize: 16 }}>
          The brief's two scenarios
        </h2>
        <div className="row" style={{ alignItems: "stretch" }}>
          {featured.map((s) => (
            <div key={s.id} style={{ flex: "1 1 520px", minWidth: 0, display: "flex" }}>
              <Card s={s} large />
            </div>
          ))}
        </div>
      </section>
      <section aria-labelledby="all" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "10px 16px",
            marginTop: 6,
          }}
        >
          <h2 id="all" style={{ margin: "0 2px", fontSize: 16 }}>
            All scenarios
          </h2>
          <div className="seg" role="group" aria-label="Filter scenarios">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                style={{ minHeight: 40 }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 440px), 1fr))",
            gap: 14,
          }}
        >
          {shown.map((s) => (
            <Card key={s.id} s={s} />
          ))}
        </div>
      </section>
      <p className="muted" style={{ margin: "4px 2px 0" }}>
        Baselines: a static ABC layout set once from the history period, and a quarterly full
        re-slot. All results are simulations on UCI Online Retail II orders (CC BY 4.0), not
        measured savings. Walking speed {"1.0 m/s"} and {data.minutes_per_move} minutes per move are
        assumptions.
      </p>
    </main>
  );
}
