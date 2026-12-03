import { RAMP } from "../lib/layout";

export function RampLegend({ edges }: { edges: number[] }) {
  const labels = [
    `<${edges[0]}`,
    ...edges.slice(1).map((e, i) => `${edges[i]}\u2013${e}`),
    `${edges[edges.length - 1]}+`,
  ];
  return (
    <div className="legend-ramp">
      {RAMP.map((color, i) => (
        <i
          key={color}
          style={{
            background: color,
            borderRadius: i === 0 ? "3px 0 0 3px" : i === RAMP.length - 1 ? "0 3px 3px 0" : 0,
          }}
        />
      ))}
      {labels.map((text) => (
        <span key={text}>{text}</span>
      ))}
    </div>
  );
}

export function RampStrip() {
  return (
    <span style={{ display: "inline-flex", gap: 1 }} aria-hidden="true">
      {RAMP.map((color) => (
        <span key={color} style={{ width: 14, height: 9, background: color }} />
      ))}
    </span>
  );
}
