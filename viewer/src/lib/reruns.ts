import { useSyncExternalStore } from "react";
import { dataUrl, type Scenario } from "../data";
import { engine } from "../engine/client";
import type { ScenarioRun } from "../engine/messages";

export type Rerun =
  | { state: "queued"; seeds: number[] }
  | {
      state: "running";
      seeds: number[];
      message: string;
      started: number;
      replays: number;
    }
  | { state: "done"; run: ScenarioRun }
  | { state: "failed"; seeds: number[]; message: string };

export interface RerunState {
  runs: Record<string, Rerun>;
  batch: string[];
  batchStarted: number | null;
  batchEnded: number | null;
  open: boolean;
}

let state: RerunState = {
  runs: {},
  batch: [],
  batchStarted: null,
  batchEnded: null,
  open: false,
};
let queue: { id: string; seeds: number[] }[] = [];
let active: string | null = null;
const listeners = new Set<() => void>();
const REPLAY = /seed \d+: [\d.]+s$/;

function update(patch: Partial<RerunState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function set(id: string, value: Rerun | null) {
  const runs = { ...state.runs };
  if (value) runs[id] = value;
  else delete runs[id];
  update({ runs });
}

engine.listen((reply) => {
  if (!active || (reply.type !== "status" && reply.type !== "scenario-progress")) return;
  const current = state.runs[active];
  if (current?.state !== "running") return;
  set(active, {
    ...current,
    message: reply.message,
    replays: current.replays + (REPLAY.test(reply.message) ? 1 : 0),
  });
});

async function pump() {
  if (active) return;
  const next = queue.shift();
  if (!next) return;
  active = next.id;
  set(next.id, {
    state: "running",
    seeds: next.seeds,
    message: "Starting the Python engine",
    started: Date.now(),
    replays: 0,
  });
  try {
    await engine.init();
    const run = await engine.request<ScenarioRun>({
      type: "scenario",
      scenario: next.id,
      seeds: next.seeds,
      dataBase: new URL(dataUrl(""), window.location.href).href,
    });
    set(next.id, { state: "done", run });
  } catch (e) {
    set(next.id, { state: "failed", seeds: next.seeds, message: (e as Error).message });
  }
  active = null;
  if (!queue.length) update({ batchEnded: Date.now() });
  void pump();
}

export function rerun(ids: string[], seeds: number[]) {
  const finished = state.batch.every((id) => {
    const r = state.runs[id];
    return r?.state === "done" || r?.state === "failed";
  });
  let batch = finished ? [] : state.batch.slice();
  for (const id of ids) {
    if (id === active || queue.some((q) => q.id === id)) continue;
    queue.push({ id, seeds });
    batch = batch.filter((b) => b !== id).concat(id);
    set(id, { state: "queued", seeds });
  }
  update({
    batch,
    batchStarted: finished ? Date.now() : (state.batchStarted ?? Date.now()),
    batchEnded: null,
  });
  void pump();
}

export function cancelQueued() {
  const dropped = queue;
  queue = [];
  dropped.forEach((q) => set(q.id, null));
  update({ batch: state.batch.filter((id) => !dropped.some((q) => q.id === id)) });
}

export function dismissBatch() {
  update({ batch: [], batchStarted: null, batchEnded: null, open: false });
}

export function setDockOpen(open: boolean) {
  update({ open });
}

export function useRerunState(): RerunState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function useReruns(): Record<string, Rerun> {
  return useRerunState().runs;
}

export type Verdict = "match" | "differs" | "other-seeds";

export function compare(run: ScenarioRun, published: Scenario, publishedSeeds: number[]): Verdict {
  if (run.seeds.join() !== publishedSeeds.join()) return "other-seeds";
  return run.result === published.result && run.passed === published.passed ? "match" : "differs";
}

export interface BatchSummary {
  total: number;
  done: number;
  failed: number;
  running: string | null;
  queued: number;
  finished: boolean;
}

export function summarise(s: RerunState): BatchSummary {
  const states = s.batch.map((id) => s.runs[id]?.state);
  const done = states.filter((x) => x === "done").length;
  const failed = states.filter((x) => x === "failed").length;
  return {
    total: s.batch.length,
    done,
    failed,
    running: s.batch.find((id) => s.runs[id]?.state === "running") ?? null,
    queued: states.filter((x) => x === "queued").length,
    finished: s.batch.length > 0 && done + failed === s.batch.length,
  };
}
