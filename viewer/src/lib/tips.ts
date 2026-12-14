import type { PageId } from "../route";

export type TipPage = PageId | "start";

export interface Tip {
  target: string;
  title: string;
  text: string;
}

const NEXT: Tip = {
  target: "tour-next",
  title: "Next step",
  text: "When you are done here, this takes you to the next view.",
};

const INTRO: Tip[] = [
  {
    target: "demo",
    title: "The idea in 20 seconds",
    text: "Picks make products glow, glows fade at night, and a few busy products move closer to dispatch.",
  },
  {
    target: "hero-run",
    title: "Start here",
    text: "Opens the Run page. Nothing runs until you press Run there.",
  },
  {
    target: "nav",
    title: "The views",
    text: "Each view shows one part of the story; My warehouse keeps your own warehouse day to day. Home brings you back here.",
  },
];

export const TIPS: Record<TipPage, Tip[]> = {
  home: INTRO,
  about: INTRO,
  start: [
    {
      target: "start-pick",
      title: "Your warehouses",
      text: "Open the one you are working on today. The last one you opened is marked.",
    },
    {
      target: "start-about",
      title: "The introduction",
      text: "What Scentra does and how it works is always here.",
    },
  ],
  run: [
    {
      target: "run-quickstart",
      title: "Fastest way in",
      text: "Run on sample data, or load your own order file.",
    },
    {
      target: "run-step-1",
      title: "1 · Your warehouse",
      text: "Aisles, bays and where dispatch is. Keep the defaults if you are just exploring.",
    },
    {
      target: "run-shape",
      title: "Any shape",
      text: "Not a rectangle? Switch here and draw your floor plan: racks, aisles, walls and dispatch doors.",
    },
    {
      target: "run-step-2",
      title: "2 · Your orders",
      text: "A CSV or Excel file with one row per product per order. It never leaves this browser.",
    },
    {
      target: "run-step-3",
      title: "3 · Where products are now (optional)",
      text: "Upload where each product sits today, and mark products that must not move. Results then compare against your current layout.",
    },
    {
      target: "run-settings",
      title: "4 · Settings (optional)",
      text: "Change the planner or add stress tests. The defaults are tuned already.",
    },
    {
      target: "run-action",
      title: "Run",
      text: "Press Run. Results appear on the right, followed by what to look at next.",
    },
    {
      target: "run-save",
      title: "Use it every day",
      text: "After a run, save the warehouse, its settings and these sales. Then add each day's sales on My warehouse.",
    },
  ],
  warehouse: [
    {
      target: "profile-head",
      title: "Your saved warehouse",
      text: "Saved in this browser only. Export a copy to use it on another computer. With several warehouses, Switch warehouse changes which one you work on.",
    },
    {
      target: "profile-backup",
      title: "Automatic backups",
      text: "In Chrome or Edge, choose a folder once and a copy is written there after every change. If this browser's data is cleared, import the newest file.",
    },
    {
      target: "profile-sales",
      title: "1 · Add the day's sales",
      text: "Upload the day's order lines after picking. Days already saved are flagged before anything is replaced.",
    },
    {
      target: "profile-tonight",
      title: "2 · Tonight's moves",
      text: "Do them in order and mark each one done or skipped. Only moves marked done change the saved layout.",
    },
    {
      target: "profile-changes",
      title: "3 · Changes by hand",
      text: "Record moves made outside the plan, or upload a fresh locations file after a stock count.",
    },
    {
      target: "profile-design",
      title: "Warehouse design",
      text: "The layout saved with this warehouse. Darker racks are closer to dispatch.",
    },
    {
      target: "profile-progress",
      title: "Since you started",
      text: "Your saved orders walked with and without the moves marked done. Modelled, not measured.",
    },
  ],
  "3d": [
    {
      target: "kpis",
      title: "Today at a glance",
      text: "How much less Scentra walks than a static layout, and how many moves it makes.",
    },
    {
      target: "3d-static",
      title: "Static layout",
      text: "Set once from last year's sales. Darker blue means a busier product.",
    },
    {
      target: "3d-scentra",
      title: "Scentra",
      text: "Busy products drift towards dispatch, a few moves each night. Drag to rotate; ⤢ opens it full screen.",
    },
    {
      target: "3d-replay",
      title: "What is happening now",
      text: "The order being picked, metres walked in each layout and every item as it is picked. At night, tonight's moves.",
    },
    {
      target: "timeline",
      title: "Play the year",
      text: "Press play. Watch each order walks real orders in both warehouses, then shows the night's moves.",
    },
    NEXT,
  ],
  "top-down": [
    {
      target: "route-static",
      title: "One real order",
      text: "The orange line is the picker's walk on the static layout.",
    },
    {
      target: "route-scentra",
      title: "Same order, Scentra",
      text: "Busy products are closer to dispatch, so the walk is shorter.",
    },
    {
      target: "timeline",
      title: "Other days",
      text: "Move along the timeline to see a different order.",
    },
    NEXT,
  ],
  "move-plan": [
    {
      target: "plan-head",
      title: "Tonight's work",
      text: "How many moves the night crew makes and how long they take.",
    },
    {
      target: "plan-table",
      title: "The move list",
      text: "Each row moves a busy product closer and swaps it with a quieter one.",
    },
    {
      target: "plan-approve",
      title: "Try the workflow",
      text: "Approve the plan, then tick each move as scanned.",
    },
    {
      target: "plan-map",
      title: "On the floor",
      text: "Numbered arrows show where each move happens.",
    },
    NEXT,
  ],
  "what-if": [
    {
      target: "wi-settings",
      title: "Your site",
      text: "Change how long a move takes or how busy you are.",
    },
    {
      target: "wi-chart",
      title: "Where moves stop paying",
      text: "Net hours saved for each nightly move budget. Above zero means it pays.",
    },
    {
      target: "wi-rec",
      title: "Recommendation",
      text: "The budget with the best payback for your settings.",
    },
    NEXT,
  ],
  tests: [
    {
      target: "tests-summary",
      title: "The scorecard",
      text: "How many scenarios pass their rule.",
    },
    {
      target: "tests-rerun",
      title: "Check it yourself",
      text: "Re-run the tests in your browser and compare with the published results.",
    },
    {
      target: "tests-card",
      title: "One scenario",
      text: "The claim, the result and a button to replay just this test.",
    },
  ],
};

const KEY = "scentra.tips.seen";

export function seenTips(page: TipPage): boolean {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]).includes(page);
  } catch {
    return false;
  }
}

export function markTipsSeen(page: TipPage) {
  try {
    const seen = new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]);
    seen.add(page);
    localStorage.setItem(KEY, JSON.stringify([...seen]));
  } catch {
    return;
  }
}

export const SHOW_TIPS = "scentra:show-tips";

export function showTips() {
  window.dispatchEvent(new Event(SHOW_TIPS));
}
