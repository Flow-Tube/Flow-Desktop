import { useEffect, useState } from "react";

import { suggestTitles, type TitleSummary } from "../api/titles";
import { useDebounce } from "../useDebounce";

/** Titles named like the query, empty until something is typed; `null` while it loads. */
export function useTitleResults(query: string): TitleSummary[] | null {
  const typed = useDebounce(query.trim(), 300);
  const [results, setResults] = useState<TitleSummary[] | null>([]);
  useEffect(() => {
    if (!typed) {
      setResults([]);
      return;
    }
    let live = true;
    setResults(null);
    suggestTitles(typed)
      .then((found) => live && setResults(found.titles))
      .catch((error) => {
        console.error("Failed to search titles", error);
        if (live) setResults([]);
      });
    return () => {
      live = false;
    };
  }, [typed]);
  return results;
}
