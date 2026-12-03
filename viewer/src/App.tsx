import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Brand from "./components/Brand";
import Timeline from "./components/Timeline";
import TourBar from "./components/TourBar";
import { loadIndex, type Index } from "./data";
import { isPeak, longDate } from "./lib/format";
import { href, TABS, useRoute, type TabId } from "./route";
import MovePlanTab from "./tabs/MovePlanTab";
import RunTab from "./tabs/RunTab";
import TestsTab from "./tabs/TestsTab";
import TopDownTab from "./tabs/TopDownTab";
import WhatIfTab from "./tabs/WhatIfTab";

const ThreeDTab = lazy(() => import("./tabs/ThreeDTab"));

const DAY_TABS: TabId[] = ["3d", "top-down", "move-plan"];
const DEFAULT_DAY = "2011-11-15";

export default function App() {
  const [route, navigate] = useRoute();
  const [index, setIndex] = useState<Index | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadIndex().then(setIndex, (e: Error) => setError(e.message));
  }, []);

  const dates = useMemo(() => index?.dates ?? [], [index]);
  const wanted = route.day ?? DEFAULT_DAY;
  const dayIndex = Math.max(
    0,
    dates.indexOf(wanted) >= 0 ? dates.indexOf(wanted) : dates.length - 1,
  );
  const day = dates[dayIndex];
  const isDayTab = DAY_TABS.includes(route.tab);

  const setDay = useCallback(
    (i: number) => navigate({ tab: route.tab, day: dates[i] }),
    [navigate, route.tab, dates],
  );

  const title: Record<TabId, React.ReactNode> = {
    run: (
      <>
        <span className="header-title">Run on your warehouse</span>
        <span className="chip chip-good">Your data stays in this browser</span>
      </>
    ),
    "3d": null,
    "top-down": null,
    "move-plan": null,
    "what-if": <span className="header-title">Settings · means of 5 seeds on the test year</span>,
    tests: (
      <>
        <span className="header-title">Test results</span>
        <span className="chip chip-warn">Simulated on real orders</span>
      </>
    ),
  };

  return (
    <div className="app">
      <header className="header">
        <Brand />
        <div className="divider" />
        {isDayTab && day ? (
          <>
            <span className="header-title">
              {longDate(day)}
              {route.tab === "move-plan" ? " · night shift" : ""}
            </span>
            {isPeak(day) && <span className="chip chip-warn">Christmas peak</span>}
          </>
        ) : (
          title[route.tab]
        )}
        <div className="spacer" />
        <span className="chip chip-outline">Data: real orders · UCI Online Retail II</span>
        <nav className="tabs" aria-label="Views">
          {TABS.map((tab, i) => (
            <a
              key={tab.id}
              href={href({ tab: tab.id, day: route.day })}
              aria-current={route.tab === tab.id ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                navigate({ tab: tab.id, day: route.day });
              }}
            >
              <span className="tab-num" aria-hidden="true">
                {i + 1}
              </span>
              {tab.label}
            </a>
          ))}
        </nav>
      </header>
      {error && (
        <main className="main">
          <div className="error">Could not load the precomputed results: {error}</div>
        </main>
      )}
      {index && route.tab !== "run" && (
        <TourBar tab={route.tab} go={(tab) => navigate({ tab, day: route.day })} />
      )}
      {index && (
        <>
          {route.tab === "run" && <RunTab index={index} />}
          {route.tab === "3d" && day && (
            <Suspense fallback={<main className="main muted">Loading the 3D view…</main>}>
              <ThreeDTab index={index} date={day} />
            </Suspense>
          )}
          {route.tab === "top-down" && day && <TopDownTab index={index} date={day} />}
          {route.tab === "move-plan" && day && <MovePlanTab index={index} date={day} />}
          {route.tab === "what-if" && <WhatIfTab index={index} />}
          {route.tab === "tests" && <TestsTab />}
          {isDayTab && dates.length > 0 && (
            <Timeline dates={dates} index={dayIndex} onChange={setDay} />
          )}
        </>
      )}
    </div>
  );
}
