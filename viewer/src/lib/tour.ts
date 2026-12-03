import type { TabId } from "../route";

export interface TourStep {
  tab: TabId;
  title: string;
  why: string;
  hint: string;
}

export const TOUR: TourStep[] = [
  {
    tab: "run",
    title: "Run on your warehouse",
    why: "Compare static, quarterly and Scentra on your own orders or the sample.",
    hint: "",
  },
  {
    tab: "3d",
    title: "Watch the layout heal",
    why: "A static warehouse above a Scentra warehouse, replaying a year of real orders day by day.",
    hint: "Darker blue means a busier product. Press play at the bottom: Scentra keeps pulling busy products towards dispatch, while the static layout stays as it was set. Drag to rotate, hover a slot to see what is in it.",
  },
  {
    tab: "top-down",
    title: "Follow one order",
    why: "The same real order picked on both layouts, with its route and metres walked.",
    hint: "The orange line is the picker's route for one real order of the day. Compare the metres in the top corners, then move along the timeline to see other days.",
  },
  {
    tab: "move-plan",
    title: "See tonight's work order",
    why: "The swaps the night crew makes, the checks they pass, and a scan-to-confirm demo.",
    hint: "This is what the night shift gets: a short list of swaps, each moving a busier product closer. Approve the plan and tick moves as scanned to see the workflow.",
  },
  {
    tab: "what-if",
    title: "Tune the night crew",
    why: "Change moves per night, fade rate and threshold, and see when extra moves stop paying.",
    hint: "Each setting was replayed on the test year. Change the minutes one move takes and the chart shows where net labour saved peaks.",
  },
  {
    tab: "tests",
    title: "Check the proof",
    why: "Eleven normal, stress and exception scenarios. Re-run any of them in this browser.",
    hint: "Each card states its input, baseline, result and pass rule. Press Run this test to replay it here with the same engine and seeds, and compare with the published result.",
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
