import { useCallback, useEffect, useRef, useState } from "react";

import { getTitleCalendar, type CalendarRange } from "../api/titles";

export interface TitleCalendar {
  /** The last range read; it stays while the next one loads. */
  data: CalendarRange | null;
  /** The range shown is the one asked for. */
  current: boolean;
  failed: boolean;
  reload: () => void;
}

/** What comes out from `from` to `to` (`YYYY-MM-DD`). */
export function useTitleCalendar(from: string, to: string): TitleCalendar {
  const [state, setState] = useState<{ key: string; data: CalendarRange } | null>(null);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const key = `${from}/${to}`;
  const reload = useCallback(() => {
    const current = ++generation.current;
    setFailed(false);
    getTitleCalendar(from, to)
      .then((data) => current === generation.current && setState({ key: `${from}/${to}`, data }))
      .catch((error) => {
        if (current !== generation.current) return;
        console.error("Failed to load the calendar", error);
        setFailed(true);
      });
  }, [from, to]);
  useEffect(reload, [reload]);
  return { data: state?.data ?? null, current: state?.key === key, failed, reload };
}
