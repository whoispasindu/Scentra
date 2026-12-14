import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Brand from "./components/Brand";
import Nav from "./components/Nav";
import RunDock from "./components/RunDock";
import Tips from "./components/Tips";
import { showTips } from "./lib/tips";
import { setPlayback, useDayTicker, usePlayback } from "./replay/playback";
import Timeline from "./components/Timeline";
import TourBar from "./components/TourBar";
import { loadDay, loadIndex, loadOrders, type Index } from "./data";
import { isPeak, longDate } from "./lib/format";
import { listProfiles, type Profile } from "./lib/profiles";
import { href, useRoute, type PageId, type TabId } from "./route";
import HomePage from "./tabs/HomePage";
import MovePlanTab from "./tabs/MovePlanTab";
import ProfileTab from "./tabs/ProfileTab";
import RunTab from "./tabs/RunTab";
import StartPage from "./tabs/StartPage";
import TestsTab from "./tabs/TestsTab";
import TopDownTab from "./tabs/TopDownTab";
import WhatIfTab from "./tabs/WhatIfTab";

const ThreeDTab = lazy(() => import("./tabs/ThreeDTab"));

const DAY_TABS: PageId[] = ["3d", "top-down", "move-plan"];
const DEFAULT_DAY = "2011-11-15";

export default function App() {
  const [route, navigate] = useRoute();
  const [index, setIndex] = useState<Index | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Profile[] | null>(null);

  useEffect(() => {
    loadIndex().then(setIndex, (e: Error) => setError(e.message));
  }, []);

  const atHome = route.tab === "home";
  useEffect(() => {
    if (!atHome) return;
    let active = true;
    listProfiles().then(
      (found) => active && setSaved(found),
      () => active && setSaved([]),
    );
    return () => {
      active = false;
    };
  }, [atHome]);
  const returning = atHome && !!saved?.length;
  const introducing = route.tab === "about" || (atHome && saved?.length === 0);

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

  const watchable = route.tab === "3d";
  const { playing, speed } = usePlayback();
  useDayTicker(dayIndex, dates.length - 1, setDay, watchable, isDayTab);
  useEffect(() => {
    if (!isDayTab) setPlayback({ playing: false });
  }, [isDayTab]);
  useEffect(() => {
    if (!playing || !isDayTab) return;
    const ahead = dates.slice(dayIndex + 1, dayIndex + 3);
    for (const next of ahead) {
      loadDay(next).catch(() => undefined);
      if (watchable && (speed === "watch" || speed === 1)) loadOrders(next).catch(() => undefined);
    }
  }, [playing, speed, isDayTab, watchable, dates, dayIndex]);
  const nextDay = useCallback(() => {
    if (dayIndex >= dates.length - 1) setPlayback({ playing: false });
    else setDay(dayIndex + 1);
  }, [dayIndex, dates.length, setDay]);

  const go = useCallback((tab: TabId) => navigate({ tab, day: route.day }), [navigate, route.day]);

  const goPage = useCallback(
    (tab: PageId) => {
      navigate({ tab, day: tab === "home" || tab === "about" ? null : route.day });
      window.scrollTo({ top: 0 });
    },
    [navigate, route.day],
  );

  return (
    <div className="app">
      <header className="header">
        <a
          className="brand-link"
          href={href({ tab: "home", day: null })}
          aria-label="Scentra home"
          onClick={(event) => {
            event.preventDefault();
            goPage("home");
          }}
        >
          <Brand />
        </a>
        <Nav current={route.tab === "about" ? "home" : route.tab} day={route.day} onGo={goPage} />
        <div className="header-context">
          {isDayTab && day && (
            <>
              <span className="header-title">
                {longDate(day)}
                {route.tab === "move-plan" ? " · night" : ""}
              </span>
              {isPeak(day) && <span className="chip chip-warn">Peak</span>}
            </>
          )}
          {(route.tab === "run" || route.tab === "warehouse") && (
            <span className="chip chip-good">Stays in your browser</span>
          )}
          <button
            type="button"
            className="tips-btn"
            onClick={showTips}
            aria-label="Show tips for this page"
          >
            <span aria-hidden="true">?</span>
            <span className="tips-label">Tips</span>
          </button>
        </div>
      </header>
      {index && (!atHome || saved) && <Tips page={returning ? "start" : route.tab} />}
      {route.tab !== "tests" && <RunDock onOpenTests={() => goPage("tests")} />}
      {error && (
        <main className="main">
          <div className="error">Could not load the precomputed results: {error}</div>
        </main>
      )}
      {index &&
        route.tab !== "run" &&
        route.tab !== "home" &&
        route.tab !== "about" &&
        route.tab !== "warehouse" && <TourBar tab={route.tab} go={go} />}
      {!index && !error && <main className="main muted">Loading…</main>}
      {index && (
        <>
          {atHome && !saved && <main className="main muted">Loading…</main>}
          {returning && <StartPage index={index} saved={saved} go={goPage} />}
          {introducing && <HomePage index={index} go={go} />}
          {route.tab === "run" && <RunTab index={index} />}
          {route.tab === "warehouse" && <ProfileTab index={index} />}
          {route.tab === "3d" && day && (
            <Suspense fallback={<main className="main muted">Loading the 3D view…</main>}>
              <ThreeDTab
                index={index}
                date={day}
                dayIndex={dayIndex}
                onDay={setDay}
                onNextDay={nextDay}
              />
            </Suspense>
          )}
          {route.tab === "top-down" && day && <TopDownTab index={index} date={day} />}
          {route.tab === "move-plan" && day && <MovePlanTab index={index} date={day} />}
          {route.tab === "what-if" && <WhatIfTab index={index} />}
          {route.tab === "tests" && <TestsTab />}
          {isDayTab && dates.length > 0 && (
            <Timeline dates={dates} index={dayIndex} onChange={setDay} watchable={watchable} />
          )}
        </>
      )}
    </div>
  );
}
