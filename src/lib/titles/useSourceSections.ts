import { useEffect, useState } from "react";

import { getSourceSections, type SectionsUpdate } from "../api/mediaExt";

/** The last rows shown this session, so coming back to the page doesn't start empty. */
let remembered: SectionsUpdate | null = null;

/** The enabled sources' own browse rows (G27), growing as each source answers. */
export function useSourceSections(enabled: boolean): SectionsUpdate | null {
  const [update, setUpdate] = useState<SectionsUpdate | null>(remembered);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void getSourceSections((next) => {
      // A fresh search starts empty; keep showing the old rows until it has something.
      if (!next.done && next.sections.length === 0) return;
      remembered = next;
      if (live) setUpdate(next);
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled]);
  return update;
}
