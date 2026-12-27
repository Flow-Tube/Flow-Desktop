import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import type { CacheSnapshot, VListHandle } from "virtua";
import { LIST_SCROLL_SCOPE, placeKey } from "./usePageScrollMemory";
import { BoundedMap } from "../boundedMap";

interface SavedList {
  /** What the list showed (its filters), so a different list never opens at an old offset. */
  shape: string;
  cache: CacheSnapshot;
  offset: number;
}

/** Kept out of any store: a scroll must never re-render. */
const lists = new BoundedMap<string, SavedList>(50);

/**
 * The place in a virtual list, by history entry, as `usePageScrollMemory` keeps a page's (#912).
 * Only the rows near the view exist, so the place is the offset plus the row sizes virtua has
 * measured, which it takes back as `cache` when the list mounts. Pass the returned `cache` and
 * `onScrollEnd` to the `VList`; `ready` is true once it is rendered.
 */
export function useVirtualListMemory(listRef: RefObject<VListHandle | null>, shape: string, ready: boolean) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const [restored] = useState(() => {
    const key = placeKey(LIST_SCROLL_SCOPE, location, navigationType);
    const saved = key ? lists.get(key) : undefined;
    return saved?.shape === shape ? saved : undefined;
  });

  const entryKey = `${LIST_SCROLL_SCOPE}:${location.key}`;
  const shapeRef = useRef(shape);
  shapeRef.current = shape;
  const save = useCallback(() => {
    const list = listRef.current;
    if (list) lists.set(entryKey, { shape: shapeRef.current, cache: list.cache, offset: list.scrollOffset });
  }, [entryKey, listRef]);

  // A click that opens a video can come right after a scroll, before it counts as ended.
  useEffect(() => {
    window.addEventListener("pointerdown", save, true);
    return () => window.removeEventListener("pointerdown", save, true);
  }, [save]);

  const placedRef = useRef(false);
  useLayoutEffect(() => {
    if (!ready || placedRef.current || !restored) return;
    placedRef.current = true;
    listRef.current?.scrollTo(restored.offset);
  }, [ready, restored, listRef]);

  return { cache: restored?.cache, onScrollEnd: save };
}
