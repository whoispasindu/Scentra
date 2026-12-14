import { useEffect, useState } from "react";

export const TABS = [
  { id: "run", label: "Run" },
  { id: "warehouse", label: "My warehouse" },
  { id: "3d", label: "3D" },
  { id: "top-down", label: "Top-down" },
  { id: "move-plan", label: "Move plan" },
  { id: "what-if", label: "What-if" },
  { id: "tests", label: "Tests" },
] as const;

export type TabId = (typeof TABS)[number]["id"];
export type PageId = "home" | "about" | TabId;

export interface Route {
  tab: PageId;
  day: string | null;
}

export function parseHash(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const tab: PageId = path === "about" ? "about" : (TABS.find((t) => t.id === path)?.id ?? "home");
  const day = new URLSearchParams(query).get("day");
  return { tab, day: day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null };
}

export function href(route: Route): string {
  if (route.tab === "home") return "#/";
  if (route.tab === "about") return "#/about";
  return `#/${route.tab}${route.day ? `?day=${route.day}` : ""}`;
}

export function useRoute(): [Route, (next: Route) => void] {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const update = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  const navigate = (next: Route) => {
    const samePage = parseHash(window.location.hash).tab === next.tab;
    window.history[samePage ? "replaceState" : "pushState"](null, "", href(next));
    setRoute(next);
  };
  return [route, navigate];
}
