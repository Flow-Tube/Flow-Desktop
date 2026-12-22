import { closeNativeGlassSheet } from "../../../../lib/nativePlayerGlass";

/** The player stays visible behind an open sheet; a tap on it closes the sheet and does nothing else. */
export function SheetBackdrop() {
  return <div aria-hidden="true" data-sheet-drag-ignore className="fixed inset-0 z-50" onClick={closeNativeGlassSheet} />;
}
