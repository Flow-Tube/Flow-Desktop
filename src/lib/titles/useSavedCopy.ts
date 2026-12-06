import { useEffect, useRef, useState } from "react";

import type { SavedTitle } from "../api/titleDownloads";
import { savedTitleOf, useTitleDownloadsStore } from "../../store/useTitleDownloadsStore";

/**
 * The saved copy of what is about to play, decided once: `undefined` while the list of downloads
 * is loading, then the copy or `null`. Deleting it meanwhile doesn't turn a session into a search.
 */
export function useSavedCopy(mediaId: string): SavedTitle | null | undefined {
  const [decided, setDecided] = useState<SavedTitle | null | undefined>(undefined);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    const store = useTitleDownloadsStore.getState();
    void store
      .ensureLoaded()
      .catch(() => undefined)
      .finally(() => setDecided(savedTitleOf(useTitleDownloadsStore.getState().saved, mediaId)));
  }, [mediaId]);
  return decided;
}
