import { useCallback, useEffect, useRef, useState } from "react";

import { getUpNext, type ContinueItem } from "../api/titles";

export interface UpNext {
  items: ContinueItem[] | null;
  failed: boolean;
  reload: () => void;
}

/** The next episode of every show the viewer is Watching; null until the first read. */
export function useUpNext(): UpNext {
  const [items, setItems] = useState<ContinueItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const reload = useCallback(() => {
    const current = ++generation.current;
    setFailed(false);
    getUpNext()
      .then((next) => current === generation.current && setItems(next))
      .catch((error) => {
        if (current !== generation.current) return;
        console.error("Failed to load Up next", error);
        setFailed(true);
      });
  }, []);
  useEffect(reload, [reload]);
  return { items, failed, reload };
}
