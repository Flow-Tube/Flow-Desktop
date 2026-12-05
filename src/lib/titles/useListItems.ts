import { useCallback, useEffect, useState } from "react";

import { normalizeBackendError, type BackendApiError } from "../api/errors";
import { getListItems, orderTitleList, type ListItem } from "../api/titleLists";
import { getString } from "../i18n/index";
import { useUiStore } from "../../store/useUiStore";

export interface ListItems {
  items: ListItem[] | null;
  error: BackendApiError | null;
  reload: () => void;
  /** Puts the titles in this order at once; goes back if the save fails. */
  reorder: (next: ListItem[]) => Promise<void>;
  /** Drops titles from what is shown, once they are out of the list. */
  drop: (ids: ReadonlySet<string>) => void;
}

/** A list's titles in its own order. */
export function useListItems(list: number): ListItems {
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [error, setError] = useState<BackendApiError | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setItems(null);
    setError(null);
    getListItems(list)
      .then((next) => live && setItems(next))
      .catch((caught) => live && setError(normalizeBackendError(caught)));
    return () => {
      live = false;
    };
  }, [list, attempt]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const reorder = useCallback(
    async (next: ListItem[]) => {
      const before = items;
      setItems(next);
      try {
        await orderTitleList(
          list,
          next.map((item) => item.id),
        );
      } catch (caught) {
        console.error("Couldn't reorder a Movies & TV list", caught);
        setItems(before);
        useUiStore.getState().showToast({ variant: "error", message: getString("titles_save_failed") });
      }
    },
    [items, list],
  );
  const drop = useCallback((ids: ReadonlySet<string>) => setItems((current) => current?.filter((item) => !ids.has(item.id)) ?? null), []);
  return { items, error, reload, reorder, drop };
}
