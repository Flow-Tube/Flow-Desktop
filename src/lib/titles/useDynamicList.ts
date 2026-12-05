import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getTitleFacts, type TitleFacts } from "../api/titleFacts";
import { getDynamicListPage, type ListRules } from "../api/titleLists";
import { useTitlesStore } from "../../store/useTitlesStore";
import { EMPTY_BROWSE_FILTERS, fitsRules } from "./dynamicRules";
import type { PickCandidate } from "./pickForMe";
import { useMyServices } from "./myServices";

export interface DynamicList {
  /** Null while the first page loads, or for no list. */
  items: PickCandidate[] | null;
  failed: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
  retry: () => void;
}

/** "Everything on TMDB": discover pages, more as the viewer scrolls. */
function useTmdbList(rules: ListRules, active: boolean): DynamicList {
  const { ids } = useMyServices();
  const services = useMemo(() => [...ids], [ids]);
  const key = JSON.stringify([rules, services]);
  const [state, setState] = useState<{ key: string; items: PickCandidate[]; page: number; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const live = useRef(key);
  live.current = key;

  const fetchPage = useCallback(
    async (page: number) => {
      setLoading(true);
      setFailed(false);
      try {
        const found = await getDynamicListPage(rules, services, page);
        if (live.current !== key) return;
        setState((current) => {
          const before = current?.key === key && page > 1 ? current.items : [];
          const seen = new Set(before.map((item) => `${item.kind}:${item.tmdb}`));
          const fresh = found.items.filter((item) => !seen.has(`${item.kind}:${item.tmdb}`));
          return { key, items: [...before, ...fresh], page: found.page, total: found.totalPages };
        });
      } catch (error) {
        console.error("Failed to read a dynamic list", error);
        if (live.current === key) setFailed(true);
      } finally {
        if (live.current === key) setLoading(false);
      }
    },
    [key, rules, services],
  );

  useEffect(() => {
    if (active) void fetchPage(1);
  }, [active, fetchPage, attempt]);

  const current = state?.key === key ? state : null;
  return {
    items: current?.items ?? null,
    failed,
    hasMore: current !== null && current.page < current.total,
    loadingMore: loading && current !== null,
    loadMore: () => {
      if (current && !loading) void fetchPage(current.page + 1);
    },
    retry: () => setAttempt((n) => n + 1),
  };
}

/** "Only my titles": the library filtered on the facts cache. */
function useMineList(rules: ListRules, active: boolean): DynamicList {
  const library = useTitlesStore((s) => s.library);
  const libraryLoaded = useTitlesStore((s) => s.libraryLoaded);
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const { ids: mine } = useMyServices();
  const [facts, setFacts] = useState<{ key: string; facts: Record<string, TitleFacts> } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (active && !libraryLoaded) void loadLibrary();
  }, [active, libraryLoaded, loadLibrary]);

  const key = libraryLoaded ? library.map((entry) => entry.id).sort().join(",") : null;
  useEffect(() => {
    if (!active || key === null) return;
    let current = true;
    setFailed(false);
    const ids = key ? key.split(",") : [];
    (ids.length > 0 ? getTitleFacts(ids) : Promise.resolve({})).then(
      (found) => current && setFacts({ key, facts: found }),
      (error) => {
        console.error("Failed to read title facts for a dynamic list", error);
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [active, key, attempt]);

  const known = facts && facts.key === key ? facts.facts : null;
  const items = useMemo(() => (known ? library.filter((entry) => fitsRules(entry, known[entry.id], rules, mine)) : null), [known, library, rules, mine]);
  return { items, failed, hasMore: false, loadingMore: false, loadMore: () => undefined, retry: () => setAttempt((n) => n + 1) };
}

const NO_RULES: ListRules = { scope: "tmdb", kind: null, filters: EMPTY_BROWSE_FILTERS, myServices: false, hideFinished: false };

/** A dynamic list's titles, worked out from its rules (Q12); nothing while `rules` is null. */
export function useDynamicList(rules: ListRules | null): DynamicList {
  const tmdb = useTmdbList(rules ?? NO_RULES, rules?.scope === "tmdb");
  const mine = useMineList(rules ?? NO_RULES, rules?.scope === "mine");
  return rules?.scope === "mine" ? mine : tmdb;
}
