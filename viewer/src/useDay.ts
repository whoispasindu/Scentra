import { useEffect, useState } from "react";
import { loadDay, type Day } from "./data";

export function useDay(date: string): { day: Day | null; error: string | null } {
  const [state, setState] = useState<{ date: string; day: Day | null; error: string | null }>({
    date,
    day: null,
    error: null,
  });
  useEffect(() => {
    let active = true;
    loadDay(date).then(
      (day) => active && setState({ date, day, error: null }),
      (e: Error) => active && setState({ date, day: null, error: e.message }),
    );
    return () => {
      active = false;
    };
  }, [date]);
  return { day: state.day, error: state.error };
}
