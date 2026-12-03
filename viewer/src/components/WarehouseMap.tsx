import type { ReactNode } from "react";
import type { WarehouseMeta } from "../data";
import { binColor, faceX, hottestPerFace, xDispatch } from "../lib/layout";

interface Props {
  w: WarehouseMeta;
  bins: string;
  label: string;
  faded?: boolean;
  children?: ReactNode;
}

export function mapBounds(w: WarehouseMeta) {
  const minX = -3;
  const width = (w.aisles - 1) * w.aisle_pitch + 6;
  const top = w.bays * w.bay_width + 2;
  const height = top + 5;
  return { minX, width, top, height };
}

export default function WarehouseMap({ w, bins, label, faded, children }: Props) {
  const { minX, width, top, height } = mapBounds(w);
  const cells = hottestPerFace(w, bins);
  const dock = xDispatch(w);
  return (
    <svg
      viewBox={`${minX} 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      style={{
        width: "100%",
        height: "auto",
        display: "block",
        borderRadius: 6,
        background: "#f3f3f1",
      }}
    >
      <g opacity={faded ? 0.75 : 1}>
        {cells.map((c) => (
          <rect
            key={`${c.aisle}-${c.side}-${c.bay}`}
            x={faceX(w, c.aisle, c.side)}
            y={top - (c.bay + 1) * w.bay_width + 0.1}
            width={0.95}
            height={w.bay_width - 0.2}
            fill={binColor(c.bin)}
          />
        ))}
      </g>
      <rect x={dock - 7} y={top + 1.5} width={14} height={3} rx={0.3} fill="#9aa3ad" />
      <text
        x={dock}
        y={top + 3.55}
        fontSize={1.4}
        fontWeight={700}
        fill="#ffffff"
        textAnchor="middle"
        letterSpacing={0.1}
      >
        DISPATCH
      </text>
      {children}
    </svg>
  );
}
