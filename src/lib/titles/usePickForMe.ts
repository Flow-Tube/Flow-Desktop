import { useEffect, useMemo, useState } from "react";

import { getTitleFacts, type TitleFacts } from "../api/titleFacts";
import { getListItems } from "../api/titleLists";
import { useTitleListsStore } from "../../store/useTitleListsStore";
import { useTitlesStore } from "../../store/useTitlesStore";
import type { PickCandidate } from "./pickForMe";
import { useDynamicList } from "./useDynamicList";

/** Plan to watch, or one of the viewer's lists (Q11). */
export type PickSource = "plan" | number;

export interface PickPool {
  /** Null while loading. */
  candidates: PickCandidate[] | null;
  /** Null while loading; titles TMDB couldn't answer for are missing. */
  facts: Record<string, TitleFacts> | null;
  failed: boolean;
}

/** The titles Pick for me chooses from, and their runtime, genres and services. */
export function usePickForMe(source: PickSource): PickPool {
  const library = useTitlesStore((s) => s.library);
  const libraryLoaded = useTitlesStore((s) => s.libraryLoaded);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const listsLoaded = useTitleListsStore((s) => s.loaded);
  const rules = useTitleListsStore((s) => (source === "plan" ? null : (s.lists.find((l) => l.id === source)?.rules ?? null)));
  const dynamic = useDynamicList(rules);
  const loadLists = useTitleListsStore((s) => s.load);
  const [listItems, setListItems] = useState<{ id: number; items: PickCandidate[] } | null>(null);
  const [facts, setFacts] = useState<{ key: string; facts: Record<string, TitleFacts> } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!libraryLoaded) void loadLibrary();
    if (!listsLoaded) void loadLists();
  }, [libraryLoaded, listsLoaded, loadLibrary, loadLists]);

  useEffect(() => {
    if (source === "plan" || rules) return;
    let live = true;
    setFailed(false);
    getListItems(source).then(
      (items) => live && setListItems({ id: source, items }),
      (error) => {
        console.error("Failed to read a list for Pick for me", error);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [source, rules]);

  const candidates = useMemo(() => {
    if (source === "plan") return libraryLoaded ? library.filter((entry) => entry.status === "plan") : null;
    if (rules) return dynamic.items;
    return listItems?.id === source ? listItems.items : null;
  }, [source, rules, dynamic.items, library, libraryLoaded, listItems]);

  const key = candidates ? candidates.map((c) => c.id).sort().join(",") : null;
  useEffect(() => {
    if (key === null) return;
    if (key === "") {
      setFacts({ key, facts: {} });
      return;
    }
    let live = true;
    getTitleFacts(key.split(",")).then(
      (found) => live && setFacts({ key, facts: found }),
      (error) => {
        console.error("Failed to read title facts", error);
        // Filters that need facts then find nothing, but kind and decade still work.
        if (live) setFacts({ key, facts: {} });
      },
    );
    return () => {
      live = false;
    };
  }, [key]);

  return { candidates, facts: facts && facts.key === key ? facts.facts : null, failed: failed || (rules !== null && dynamic.failed) };
}
