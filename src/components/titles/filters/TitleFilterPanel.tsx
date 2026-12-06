import { useEffect, useRef, type ReactNode } from "react";

import { getString } from "../../../lib/i18n/index";
import { Button } from "../../ui/Button";

/** The Filters panel's frame, as the YouTube results have it: columns, then a hint and Done. */
export function TitleFilterPanel({ id, onClose, children, hint }: { id: string; onClose: () => void; children: ReactNode; hint?: string }) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panelRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={panelRef}
      id={id}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      className="animate-menu-in flex flex-col gap-3 rounded-2xl border border-outline-soft bg-surface-container-low px-4 pb-3 pt-4"
    >
      <div className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">{children}</div>
      <div className="flex items-center gap-3 border-t border-outline-soft pt-3">
        <p className="min-w-0 flex-1 text-xs text-chrome-neutral-400">{hint ?? getString("search_filters_hint")}</p>
        <Button variant="secondary" size="sm" onClick={onClose}>
          {getString("search_filters_done")}
        </Button>
      </div>
    </div>
  );
}
