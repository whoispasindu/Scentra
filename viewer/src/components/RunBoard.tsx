import { useEffect, useState } from "react";
import { loadScenarios, type Scenario, type Scenarios } from "../data";
import { clock, useNow } from "../lib/motion";
import {
  cancelQueued,
  compare,
  dismissBatch,
  summarise,
  useRerunState,
  type Rerun,
} from "../lib/reruns";

export function useScenarioData(): Scenarios | null {
  const [data, setData] = useState<Scenarios | null>(null);
  useEffect(() => {
    loadScenarios().then(setData, () => setData(null));
  }, []);
  return data;
}

function Status({
  r,
  s,
  seeds,
  now,
}: {
  r: Rerun | undefined;
  s: Scenario | undefined;
  seeds: number[];
  now: number;
}) {
  if (!r || r.state === "queued") return <span className="rb-status rb-wait">Waiting</span>;
  if (r.state === "running")
    return (
      <span className="rb-status rb-run">
        <span className="spinner" aria-hidden="true" />
        {clock(now - r.started)}
      </span>
    );
  if (r.state === "failed") return <span className="rb-status rb-bad">Error</span>;
  const verdict = s ? compare(r.run, s, seeds) : "other-seeds";
  return (
    <span className="rb-status rb-done">
      <span className={`rb-pass ${r.run.passed === false ? "is-fail" : ""}`}>
        {r.run.passed === null ? "REPORTED" : r.run.passed ? "PASS" : "FAIL"}
      </span>
      {verdict === "match" && <span className="rb-match">✓ matches</span>}
      {verdict === "differs" && <span className="rb-differs">≠ differs</span>}
      {verdict === "other-seeds" && (
        <span className="muted" title="The published results use all seeds">
          {r.run.seeds.length === 1 ? `seed ${r.run.seeds[0]}` : `${r.run.seeds.length} seeds`}
        </span>
      )}
    </span>
  );
}

export function RunHeader({ compact }: { compact?: boolean }) {
  const state = useRerunState();
  const data = useScenarioData();
  const sum = summarise(state);
  const now = useNow(!sum.finished && sum.total > 0);
  const verdicts = state.batch.flatMap((id) => {
    const r = state.runs[id];
    const s = data?.scenarios.find((x) => x.id === id);
    return r?.state === "done" && s && data
      ? [{ run: r.run, v: compare(r.run, s, data.seeds) }]
      : [];
  });
  const comparable = verdicts.filter((x) => x.v !== "other-seeds");
  const matched = comparable.filter((x) => x.v === "match").length;
  const ruled = verdicts.filter((x) => x.run.passed !== null);
  const passed = ruled.filter((x) => x.run.passed).length;
  const outcome =
    comparable.length > 0
      ? `${matched} of ${comparable.length} match the published results`
      : `${passed} of ${ruled.length} pass their rule`;
  const seedNote =
    sum.finished && comparable.length < verdicts.length
      ? ` · seed 1 only, published results use all ${data?.seeds.length ?? 5} seeds`
      : "";
  const runningRun = sum.running ? state.runs[sum.running] : undefined;
  const partial =
    runningRun?.state === "running" ? 0.9 * (1 - 1 / (1 + runningRun.replays / 8)) : 0;
  const pct = sum.total ? (100 * (sum.done + sum.failed + partial)) / sum.total : 0;
  const elapsed = state.batchStarted ? (state.batchEnded ?? now) - state.batchStarted : 0;
  return (
    <div className={`rb-head ${compact ? "is-compact" : ""} ${sum.finished ? "is-finished" : ""}`}>
      <div className="rb-head-text">
        {sum.finished ? (
          <strong>
            <span className="rb-burst" aria-hidden="true">
              ✓
            </span>
            {sum.total} test{sum.total === 1 ? "" : "s"} re-run · {outcome}
          </strong>
        ) : (
          <strong>
            Re-running tests · {sum.done + sum.failed} of {sum.total} done
          </strong>
        )}
        <span className="muted">
          {sum.finished ? "Finished" : "Elapsed"} {clock(elapsed)}
          {sum.queued > 0 ? ` · ${sum.queued} waiting` : ""}
          {seedNote}
        </span>
      </div>
      <div
        className="rb-bar"
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function RunBoard({ variant }: { variant: "page" | "dock" }) {
  const state = useRerunState();
  const data = useScenarioData();
  const sum = summarise(state);
  const now = useNow(!!sum.running);
  if (!state.batch.length) return null;
  const seeds = data?.seeds ?? [];
  return (
    <div className={`rb rb-${variant}`}>
      {variant === "page" && <RunHeader />}
      <ol className="rb-list">
        {state.batch.map((id) => {
          const r = state.runs[id];
          const s = data?.scenarios.find((x) => x.id === id);
          return (
            <li key={id} className={`rb-row is-${r?.state ?? "queued"}`}>
              <span className="rb-id">{id}</span>
              <span className="rb-body">
                <span className="rb-title">{s?.title ?? id}</span>
                {r?.state === "running" && (
                  <span className="rb-msg">
                    {r.replays > 0 ? `${r.replays} replays · ` : ""}
                    {r.message}
                  </span>
                )}
                {r?.state === "done" && variant === "page" && (
                  <span className="rb-msg">
                    {r.run.headline} {r.run.headline_note}
                  </span>
                )}
                {r?.state === "failed" && <span className="rb-msg">{r.message}</span>}
              </span>
              <Status r={r} s={s} seeds={seeds} now={now} />
            </li>
          );
        })}
      </ol>
      <div className="rb-actions">
        {variant === "dock" && sum.queued > 0 && (
          <button type="button" className="btn" onClick={cancelQueued}>
            Stop after this test
          </button>
        )}
        {sum.finished && (
          <button type="button" className="btn" onClick={dismissBatch}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
