import type { TabId } from "../route";

export interface TourStep {
  tab: TabId;
  title: string;
  why: string;
  hint: string;
  more: string;
}

export const TOUR: TourStep[] = [
  {
    tab: "run",
    title: "Run on your warehouse",
    why: "Your orders or the sample, in a minute.",
    hint: "",
    more: "",
  },
  {
    tab: "3d",
    title: "Watch the layout heal",
    why: "A year of real orders, day by day.",
    hint: "Press play at the bottom: pickers walk real orders, then cartons move at night.",
    more: "The left warehouse keeps its layout all year. The right one is Scentra: each night it pulls a few busy products towards dispatch. With Watch each order, both pickers walk the same real orders at the same speed, so the shorter walk finishes first; the rest of the day fast-forwards as flashes, then tonight's moves fly to their new slots. Darker blue means a busier product. Drag to rotate, scroll to zoom, hover a slot to see what is in it, and press ⤢ for full screen.",
  },
  {
    tab: "top-down",
    title: "Follow one order",
    why: "One real order, both layouts, metres walked.",
    hint: "Compare the two orange routes and their metres.",
    more: "The orange line is the picker's route for one real order of the day, using the same S-shape routing rule on both layouts. Move along the timeline to see other days.",
  },
  {
    tab: "move-plan",
    title: "See tonight's work order",
    why: "The few swaps the night crew makes.",
    hint: "Approve the plan, then tick moves as scanned.",
    more: "This is what the night shift gets: a short list of swaps, each moving a busier product closer to dispatch, plus the safety checks the plan passed. Approval and scanning are a demo kept in this page only.",
  },
  {
    tab: "what-if",
    title: "Tune the night crew",
    why: "When do extra moves stop paying?",
    hint: "Drag the sliders and watch the best budget change.",
    more: "Each setting was replayed on the test year. Change the minutes one move takes and the chart shows where net labour saved (walking saved minus moving time) peaks.",
  },
  {
    tab: "tests",
    title: "Check the proof",
    why: "11 scenarios you can re-run yourself.",
    hint: "Press Run this test on any card to replay it here.",
    more: "Normal, stress and exception scenarios, each against a static layout and a quarterly re-slot on the same orders. A re-run uses the same Python engine and seeds, and says whether it matches the published result.",
  },
];

export const NEXT_STEPS = TOUR.slice(1);

export function tourStep(tab: TabId): { step: TourStep; index: number } {
  const index = Math.max(
    0,
    TOUR.findIndex((s) => s.tab === tab),
  );
  return { step: TOUR[index], index };
}
