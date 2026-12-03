import { useEffect, useState } from "react";

export const TABS = [
  { id: "run", label: "Run" },
  { id: "3d", label: "3D" },
  { id: "top-down", label: "Top-down" },
  { id: "move-plan", label: "Move plan" },
  { id: "what-if", label: "What-if" },
  { id: "tests", label: "Tests" },
] as const;

export type TabId = (typeof TABS)[number]["id"];

export interface Route {
  tab: TabId;
  day: string | null;
}

export function parseHash(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const tab = (TABS.find((t) => t.id === path)?.id ?? "run") as TabId;
  const day = new URLSearchParams(query).get("day");
  return { tab, day: day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null };
}

export function href(route: Route): string {
  return `#/${route.tab}${route.day ? `?day=${route.day}` : ""}`;
}

export function useRoute(): [Route, (next: Route) => void] {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const update = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const navigate = (next: Route) => {
    window.history.replaceState(null, "", href(next));
    setRoute(next);
  };
  return [route, navigate];
}
