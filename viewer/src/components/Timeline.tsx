import { useEffect, useMemo, useState } from "react";
import { monthName } from "../lib/format";

interface Props {
  dates: string[];
  index: number;
  onChange: (index: number) => void;
}

const SPEEDS = [1, 4, 10];

export default function Timeline({ dates, index, onChange }: Props) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const last = dates.length - 1;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      onChange(index >= last ? last : index + 1);
      if (index >= last) setPlaying(false);
    }, 1000 / speed);
    return () => window.clearInterval(timer);
  }, [playing, speed, index, last, onChange]);

  const ticks = useMemo(() => {
    const seen = new Set<string>();
    const result: { label: string; left: number }[] = [];
    dates.forEach((date, i) => {
      const month = date.slice(0, 7);
      if (seen.has(month)) return;
      seen.add(month);
      const isEdge = seen.size === 1 || month.endsWith("-12");
      const left = (100 * i) / last;
      const previous = result[result.length - 1];
      if (previous && left - previous.left < 7) return;
      result.push({
        label: isEdge ? `${monthName(month)} ${month.slice(2, 4)}` : monthName(month),
        left,
      });
    });
    return result;
  }, [dates, last]);

  return (
    <footer className="timeline no-print" data-tip="timeline">
      <button
        type="button"
        className="play"
        aria-label={playing ? "Pause" : "Play the test year"}
        onClick={() => {
          if (index >= last) onChange(0);
          setPlaying(!playing);
        }}
      >
        {playing ? (
          <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
            <rect x="2" y="2" width="3.5" height="12" fill="#fff" />
            <rect x="8.5" y="2" width="3.5" height="12" fill="#fff" />
          </svg>
        ) : (
          <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
            <path d="M3 1.8v12.4L13 8z" fill="#fff" />
          </svg>
        )}
      </button>
      <div className="track">
        <input
          type="range"
          min={0}
          max={last}
          value={index}
          aria-label="Picking day"
          aria-valuetext={dates[index]}
          onChange={(event) => {
            setPlaying(false);
            onChange(Number(event.target.value));
          }}
        />
        <div className="ticks" aria-hidden="true">
          {ticks.map((tick, i) => (
            <span
              key={tick.label + i}
              style={{
                left: `${tick.left}%`,
                transform: `translateX(${i === 0 ? "0" : tick.left > 96 ? "-100%" : "-50%"})`,
              }}
            >
              {tick.label}
            </span>
          ))}
        </div>
      </div>
      <label className="muted" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        Day {index + 1} of {dates.length}
        <select
          value={speed}
          onChange={(event) => setSpeed(Number(event.target.value))}
          style={{ minHeight: 32, borderRadius: 6, border: "1px solid #d6d5cf" }}
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s} day{s > 1 ? "s" : ""} / sec
            </option>
          ))}
        </select>
      </label>
    </footer>
  );
}
