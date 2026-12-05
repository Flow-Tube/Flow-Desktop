import { useCallback, useMemo } from "react";

import type { LibraryEntry, TitleKind } from "../api/titles";
import { SETTINGS } from "../settings/schema";
import { useBoolPref } from "../usePreference";
import { useTitlesStore } from "../../store/useTitlesStore";

type Titled = { kind: TitleKind; tmdb: number };

const keyOf = (title: Titled) => `${title.kind}:${title.tmdb}`;

/** Titles the viewer finished, by kind and TMDB id. */
export function completedKeys(library: LibraryEntry[]): Set<string> {
  return new Set(library.filter((entry) => entry.status === "completed").map(keyOf));
}

/** Leaves out what the viewer finished; the same list when nothing is. */
export function withoutCompleted<T extends Titled>(items: T[], completed: ReadonlySet<string>): T[] {
  if (completed.size === 0) return items;
  const kept = items.filter((item) => !completed.has(keyOf(item)));
  return kept.length === items.length ? items : kept;
}

/** The Hide watched switch for rows of titles, and what it leaves out while it's on. */
export function useHideWatchedRows() {
  const [on, setOn] = useBoolPref(SETTINGS.TITLES_HIDE_WATCHED_ROWS, false);
  const library = useTitlesStore((s) => s.library);
  const completed = useMemo(() => (on ? completedKeys(library) : new Set<string>()), [on, library]);
  const filter = useCallback(<T extends Titled>(items: T[]) => withoutCompleted(items, completed), [completed]);
  return { on, setOn, filter };
}
