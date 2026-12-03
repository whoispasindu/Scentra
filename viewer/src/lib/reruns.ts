import { useSyncExternalStore } from "react";
import { dataUrl } from "../data";
import { engine } from "../engine/client";
import type { ScenarioRun } from "../engine/messages";

export type Rerun =
  | { state: "queued"; seeds: number[] }
  | { state: "running"; seeds: number[]; message: string; started: number }
  | { state: "done"; run: ScenarioRun }
  | { state: "failed"; seeds: number[]; message: string };

let store: Record<string, Rerun> = {};
let queue: { id: string; seeds: number[] }[] = [];
let active: string | null = null;
const listeners = new Set<() => void>();

function set(id: string, value: Rerun | null) {
  const next = { ...store };
  if (value) next[id] = value;
  else delete next[id];
  store = next;
  listeners.forEach((listener) => listener());
}

engine.listen((reply) => {
  if (!active || (reply.type !== "status" && reply.type !== "scenario-progress")) return;
  const current = store[active];
  if (current?.state === "running") set(active, { ...current, message: reply.message });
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
  void pump();
}

export function rerun(ids: string[], seeds: number[]) {
  for (const id of ids) {
    if (id === active || queue.some((q) => q.id === id)) continue;
    queue.push({ id, seeds });
    set(id, { state: "queued", seeds });
  }
  void pump();
}

export function cancelQueued() {
  const dropped = queue;
  queue = [];
  dropped.forEach((q) => set(q.id, null));
}

export function useReruns(): Record<string, Rerun> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => store,
  );
}
