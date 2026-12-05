import { useEffect, useMemo, useState } from "react";

import { getCompanyCount, type CompanyKind, type PersonPage } from "../api/titles";
import { getTitleFacts } from "../api/titleFacts";
import { useTitlesStore } from "../../store/useTitlesStore";
import { useTitleQuery } from "./useTitleQuery";
import { FEATURE_MINUTES, companyProgress, completedIds, personFilms, progressOf, type WatchedProgress } from "./watchedProgress";

const today = () => new Date().toISOString().slice(0, 10);

function useCompleted(kind: "movie" | "tv"): Set<string> {
  const library = useTitlesStore((s) => s.library);
  const loaded = useTitlesStore((s) => s.libraryLoaded);
  const load = useTitlesStore((s) => s.loadLibrary);
  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);
  return useMemo(() => completedIds(library, kind), [library, kind]);
}

/** "8 of 15 films watched" for the films a person is known for. */
export function usePersonProgress(person: PersonPage): WatchedProgress | null {
  const completed = useCompleted("movie");
  const films = useMemo(() => personFilms(person.credits, person.knownForDepartment, today()), [person]);
  return useMemo(() => progressOf(films, completed), [films, completed]);
}

/** "12 of 24 films watched" for a studio's movies, or a network's shows. */
export function useCompanyProgress(kind: CompanyKind, id: number): WatchedProgress | null {
  const completed = useCompleted(kind === "network" ? "tv" : "movie");
  const total = useTitleQuery(`count:${kind}:${id}`, () => getCompanyCount(kind, id)).data ?? 0;
  const ids = useMemo(() => [...completed].sort(), [completed]);
  const key = ids.join(",");
  const [progress, setProgress] = useState<WatchedProgress | null>(null);
  useEffect(() => {
    setProgress(null);
    if (total === 0 || ids.length === 0) return;
    let live = true;
    // Facts come from the cached details of each finished title; one missing just isn't counted.
    getTitleFacts(ids)
      .then((facts) => live && setProgress(companyProgress(facts, new Set(ids), id, total, kind === "network" ? 0 : FEATURE_MINUTES)))
      .catch(() => live && setProgress(null));
    return () => {
      live = false;
    };
    // `key` stands for `ids` by value, so a reloaded library with the same titles doesn't ask again.
  }, [key, id, kind, total]);
  return progress;
}
