import { useMemo } from "react";
import { monthName } from "../lib/format";
import { effectiveSpeed, setPlayback, SPEEDS, usePlayback, type Speed } from "../replay/playback";

interface Props {
  dates: string[];
  index: number;
  onChange: (index: number) => void;
  watchable?: boolean;
  className?: string;
}

export default function Timeline({
  dates,
  index,
  onChange,
  watchable = false,
  className = "",
}: Props) {
  const { playing, speed } = usePlayback();
  const pace = effectiveSpeed(speed, watchable);
  const last = dates.length - 1;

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
    <footer className={`timeline no-print ${className}`} data-tip="timeline">
      <button
        type="button"
        className="play"
        aria-label={playing ? "Pause" : "Play the test year"}
        onClick={() => {
          if (index >= last) onChange(0);
          setPlayback({ playing: !playing });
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
            setPlayback({ playing: false });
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
          value={String(pace)}
          aria-label="Playback speed"
          onChange={(event) => {
            const v = event.target.value;
            setPlayback({ speed: (v === "watch" ? "watch" : Number(v)) as Speed });
          }}
          style={{ minHeight: 32, borderRadius: 6, border: "1px solid #d6d5cf" }}
        >
          {SPEEDS.filter((s) => watchable || !s.watchOnly).map((s) => (
            <option key={s.value} value={String(s.value)}>
              {s.text}
            </option>
          ))}
        </select>
      </label>
    </footer>
  );
}
