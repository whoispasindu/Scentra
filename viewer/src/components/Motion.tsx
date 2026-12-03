import { useTween } from "../lib/motion";

interface NumberProps {
  value: number;
  format?: (v: number) => string;
  active?: boolean;
  duration?: number;
}

export function AnimatedNumber({
  value,
  format = (v) => Math.round(v).toLocaleString("en"),
  active = true,
  duration,
}: NumberProps) {
  const shown = useTween(value, active, duration);
  return <span className="num">{format(shown)}</span>;
}

export function More({
  summary = "More detail",
  children,
  className = "",
}: {
  summary?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <details className={`more ${className}`}>
      <summary>{summary}</summary>
      <div className="more-body">{children}</div>
    </details>
  );
}
