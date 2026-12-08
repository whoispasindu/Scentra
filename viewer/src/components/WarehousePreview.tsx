import type { WarehouseMeta } from "../data";
import { faceX, RAMP, slotCount, xDispatch } from "../lib/layout";

interface Props {
  w: WarehouseMeta;
  maxHeight?: number;
  compact?: boolean;
}

const SHADES = RAMP.slice(1);

export default function WarehousePreview({ w, maxHeight = 420, compact = false }: Props) {
  const last = (w.aisles - 1) * w.aisle_pitch;
  const depth = w.bays * w.bay_width;
  const front = depth + w.cross_aisle;
  const dock = xDispatch(w);
  const unit = Math.max(last + 6, depth + 10) / 60;
  const left = -3 - unit * 3;
  const width = last + 6 + unit * 3;
  const height = front + 4 + unit * 5;
  const maxCost = 2 * Math.max(dock, last - dock) + depth / 10 || 1;
  const shade = (x: number, y: number) => {
    const share = (2 * Math.abs(x - dock) + y / 10) / maxCost;
    return SHADES[Math.min(SHADES.length - 1, Math.floor((1 - share) * SHADES.length))];
  };
  const faces = Array.from({ length: w.aisles }, (_, aisle) =>
    Array.from({ length: w.sides }, (_, side) => ({ aisle, side })),
  ).flat();
  const floorWidth = Math.round(last + 2 * w.aisle_pitch * 0.5);
  const floorDepth = Math.round(depth + 2 * w.cross_aisle);
  return (
    <figure style={{ margin: 0 }}>
      <svg
        viewBox={`${left} ${-unit * 2} ${width} ${height + unit * 2}`}
        role="img"
        aria-label={`Top-down plan: ${w.aisles} aisles of ${w.bays} bays, ${w.levels} levels, dispatch on the ${w.dispatch}, about ${floorWidth} by ${floorDepth} metres`}
        style={{
          width: "100%",
          height: "auto",
          maxHeight,
          display: "block",
          background: "var(--floor)",
          borderRadius: 10,
        }}
      >
        <rect
          x={-2.5}
          y={-w.cross_aisle / 2}
          width={last + 5}
          height={depth + w.cross_aisle * 1.5}
          fill="#ffffff"
          stroke="#d6d5cf"
          strokeWidth={unit * 0.15}
          rx={unit * 0.4}
        />
        {faces.map(({ aisle, side }) =>
          Array.from({ length: w.bays }, (_, bay) => {
            const y = depth - (bay + 1) * w.bay_width;
            return (
              <rect
                key={`${aisle}-${side}-${bay}`}
                x={faceX(w, aisle, side)}
                y={y + 0.08}
                width={0.95}
                height={w.bay_width - 0.16}
                fill={shade(aisle * w.aisle_pitch, (bay + 0.5) * w.bay_width)}
              />
            );
          }),
        )}
        {!compact &&
          w.aisles <= 30 &&
          Array.from({ length: w.aisles }, (_, aisle) => (
            <text
              key={aisle}
              x={aisle * w.aisle_pitch + (w.sides === 2 ? -0.05 : 0)}
              y={-w.cross_aisle / 2 - unit * 0.6}
              fontSize={unit * 1.3}
              fill="#5b5e66"
              textAnchor="middle"
            >
              {aisle + 1}
            </text>
          ))}
        <rect
          x={dock - unit * 5}
          y={front + unit * 0.6}
          width={unit * 10}
          height={unit * 2.6}
          rx={unit * 0.4}
          fill="#14171c"
        />
        <text
          x={dock}
          y={front + unit * 2.35}
          fontSize={unit * 1.3}
          fontWeight={700}
          fill="#ffffff"
          textAnchor="middle"
          letterSpacing={unit * 0.08}
        >
          DISPATCH
        </text>
        {!compact && (
          <text
            x={last + 2.5}
            y={front + unit * 4.6}
            fontSize={unit * 1.3}
            fill="#5b5e66"
            textAnchor="end"
          >
            about {floorWidth} m × {floorDepth} m
          </text>
        )}
      </svg>
      {!compact && (
        <figcaption
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "6px 16px",
            marginTop: 8,
            fontSize: 12.5,
            color: "var(--ink2)",
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ display: "flex" }}>
              {SHADES.map((c) => (
                <span key={c} style={{ width: 14, height: 10, background: c }} />
              ))}
            </span>
            far → close to dispatch
          </span>
          <span>
            {w.aisles} aisles · {w.bays} bays · {w.levels} levels · {slotCount(w).toLocaleString()}{" "}
            slots
          </span>
        </figcaption>
      )}
    </figure>
  );
}
