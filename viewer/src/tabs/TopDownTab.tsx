import { RampStrip } from "../components/Legend";
import { AnimatedNumber, More } from "../components/Motion";
import WarehouseMap, { mapBounds } from "../components/WarehouseMap";
import { counted } from "../lib/format";
import type { Index, RouteView, WarehouseMeta } from "../data";
import { useDay } from "../useDay";

function Route({ w, view }: { w: WarehouseMeta; view: RouteView }) {
  const { top } = mapBounds(w);
  const d = view.path.map(([x, y], i) => `${i ? "L" : "M"}${x} ${(top - y).toFixed(2)}`).join("");
  return (
    <>
      <path
        d={d}
        pathLength={1}
        className="draw-route"
        fill="none"
        stroke="#eb6834"
        strokeWidth={0.45}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {view.picks.map(([x, y], i) => (
        <circle
          key={i}
          className="pick-pop"
          style={{ animationDelay: `${300 + i * 60}ms` }}
          cx={x}
          cy={top - y}
          r={0.62}
          fill="#14171c"
          stroke="#ffffff"
          strokeWidth={0.18}
        />
      ))}
    </>
  );
}

export default function TopDownTab({ index, date }: { index: Index; date: string }) {
  const { day, error } = useDay(date);
  if (error)
    return (
      <main className="main">
        <div className="error">{error}</div>
      </main>
    );
  if (!day) return <main className="main muted">Loading {date}…</main>;
  const w = index.warehouse;
  const order = day.route_order;
  const cut = 100 * (1 - order.trail.metres / order.static.metres);
  const panels = [
    {
      title: "Static ABC layout",
      sub: `Order ${order.id} · ${counted(order.lines, "line")}`,
      view: order.static,
      bins: day.static_bins,
      delta: null,
    },
    {
      title: "Scentra",
      sub: "Same order, same route rule",
      view: order.trail,
      bins: day.trail_bins,
      delta: cut,
    },
  ];
  return (
    <main className="main">
      <div className="row">
        {panels.map((p) => (
          <section
            key={p.title}
            className="card"
            style={{ flex: "1 1 520px", minWidth: 0 }}
            aria-label={`${p.title}, top-down route`}
            data-tip={p.delta === null ? "route-static" : "route-scentra"}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                marginBottom: 14,
              }}
            >
              <div>
                <h2 style={{ fontSize: 15 }}>{p.title}</h2>
                <p className="sub">{p.sub}</p>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="metric">
                  <AnimatedNumber value={p.view.metres} />
                  <small>m</small>
                </div>
                <div className="muted">{p.view.aisles} aisles entered</div>
                {p.delta !== null && (
                  <div className="delta">
                    {p.delta >= 0 ? "\u2212" : "+"}
                    {Math.abs(Math.round(p.delta))}% walking
                  </div>
                )}
              </div>
            </div>
            <WarehouseMap
              w={w}
              bins={p.bins}
              label={`Route for order ${order.id} on the ${p.title}: ${Math.round(p.view.metres)} metres`}
            >
              <Route key={`${date}-${order.id}`} w={w} view={p.view} />
            </WarehouseMap>
          </section>
        ))}
      </div>
      <section
        className="card"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "12px 24px",
          fontSize: 13,
          color: "#5b5e66",
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 22, height: 3, borderRadius: 2, background: "#eb6834" }} />
          Picker route
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 9, height: 9, borderRadius: "50%", background: "#14171c" }} />
          Pick location
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <RampStrip />
          Trail strength: cold → hot
        </span>
        <span className="spacer" />
        <span>
          All {day.orders} orders that day:{" "}
          <strong style={{ color: "#14171c" }}>
            {day.route_order.day_saving_pct >= 0 ? "\u2212" : "+"}
            {Math.abs(day.route_order.day_saving_pct)}% walking on average
          </strong>
        </span>
      </section>
      <More summary="How this order was chosen">
        Among the day's 12–20 line orders, the one whose saving is closest to the day's average.
        Each pair of columns is one aisle (left and right rack faces); a cell shows the hottest of
        its levels. Simulated on real orders.
      </More>
    </main>
  );
}
