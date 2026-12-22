import { createContext, useContext, type ReactNode } from "react";

/**
 * How the iOS pages show rows that upstream's Settings tabs draw. A tab is mounted out of sight as the
 * source of its rows, and each `SettingItem` in it moves (as a portal) to the place the page keeps for
 * it; one without a place isn't shown. Rows are told apart by the key of their title, not its text: the
 * player's "Comments" button and the comments themselves read the same. So every row keeps its own state, wording and behaviour,
 * an update to it from upstream arrives by itself, and only the order and the headings are ours.
 *
 * `SettingItem` and `SettingsGroup` read these through edits ios-settings.py makes.
 */
type Slots = ReadonlyMap<string, HTMLElement>;

const SlotsContext = createContext<Slots | null>(null);

/** Mounts `children` only as a source of rows for `slots`. */
export function RowSource({ slots, children }: { slots: Slots; children: ReactNode }) {
  return (
    <div hidden>
      <SlotsContext.Provider value={slots}>{children}</SlotsContext.Provider>
    </div>
  );
}

/** Where the row `id` goes: undefined to stay in place, null when no place is kept for it. */
export function useRowSlot(id: string | undefined): HTMLElement | null | undefined {
  const slots = useContext(SlotsContext);
  return slots ? ((id && slots.get(id)) || null) : undefined;
}

/** Whether this is a source of rows, where headings and cards have no place. */
export function useIsRowSource(): boolean {
  return useContext(SlotsContext) !== null;
}
