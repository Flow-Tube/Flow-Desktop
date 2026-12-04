import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import { useTabsStore } from "../../store/useTabsStore";
import { EMPTY_SELECTION, nextSelection, pruneSelection, selectIntent, type TabSelection } from "./tabSelection";

export interface TabSelectionControls {
  selection: TabSelection;
  /** Handles Cmd/Ctrl- and Shift-clicks; false for a plain click, which the caller treats as a switch. */
  selectFromClick: (id: string, event: MouseEvent) => boolean;
  /** Adds or removes one tab, as the menu's Select row does. */
  toggle: (id: string) => void;
  clear: () => void;
}

/** Which tabs are picked for a stack or a group close. Esc or a plain click lets go. */
export function useTabSelection(): TabSelectionControls {
  const [raw, setRaw] = useState<TabSelection>(EMPTY_SELECTION);
  const tabIds = useTabsStore((s) => s.tabs.map((tab) => tab.id).join(" "));
  const order = useMemo(() => (tabIds ? tabIds.split(" ") : []), [tabIds]);
  const selection = pruneSelection(raw, order);

  const clear = useCallback(() => setRaw(EMPTY_SELECTION), []);
  const toggle = useCallback(
    (id: string) => setRaw((current) => nextSelection(pruneSelection(current, order), id, "toggle", order, useTabsStore.getState().activeId)),
    [order],
  );
  const selectFromClick = useCallback(
    (id: string, event: MouseEvent) => {
      const intent = selectIntent(event);
      setRaw((current) => nextSelection(pruneSelection(current, order), id, intent, order, useTabsStore.getState().activeId));
      return intent !== "plain";
    },
    [order],
  );

  const picking = selection.ids.size > 0;
  useEffect(() => {
    if (!picking) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") clear();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [picking, clear]);

  return { selection, selectFromClick, toggle, clear };
}
