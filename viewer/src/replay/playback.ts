import { useEffect, useSyncExternalStore } from "react";

export type Speed = "watch" | 1 | 4 | 10;

export interface Playback {
  playing: boolean;
  speed: Speed;
  detail: number;
}

export const SPEEDS: { value: Speed; text: string; watchOnly?: boolean }[] = [
  { value: "watch", text: "Watch each order", watchOnly: true },
  { value: 1, text: "1 day / sec" },
  { value: 4, text: "4 days / sec" },
  { value: 10, text: "10 days / sec" },
];

export const DETAIL_CHOICES = [1, 3, 10];

let state: Playback = { playing: false, speed: "watch", detail: 3 };
const listeners = new Set<() => void>();
const watchers = new Set<(previous: Playback, next: Playback) => void>();

export function setPlayback(patch: Partial<Playback>): void {
  const previous = state;
  state = { ...state, ...patch };
  watchers.forEach((watcher) => watcher(previous, state));
  listeners.forEach((listener) => listener());
}

export function subscribePlayback(watcher: (previous: Playback, next: Playback) => void) {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

export function getPlayback(): Playback {
  return state;
}

export function usePlayback(): Playback {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function effectiveSpeed(speed: Speed, watchable: boolean): Speed {
  return speed === "watch" && !watchable ? 1 : speed;
}

export function useDayTicker(
  index: number,
  last: number,
  onChange: (index: number) => void,
  watchable: boolean,
  active: boolean,
): void {
  const { playing, speed } = usePlayback();
  const pace = effectiveSpeed(speed, watchable);
  useEffect(() => {
    if (!active || !playing || pace === "watch") return;
    const timer = window.setTimeout(() => {
      if (index >= last) setPlayback({ playing: false });
      else onChange(index + 1);
    }, 1000 / pace);
    return () => window.clearTimeout(timer);
  }, [active, playing, pace, index, last, onChange]);
}
