import type { ReactNode, RefObject } from "react";
import { SlidersHorizontal, X } from "lucide-react";

import { getString } from "../../../lib/i18n/index";
import { Chip } from "../../ui/Chip";

export interface FilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

interface TitleFilterRowProps {
  buttonRef: RefObject<HTMLButtonElement | null>;
  panelId: string;
  open: boolean;
  onToggle: () => void;
  chips: FilterChip[];
  onClearAll: () => void;
  /** At the row's end, such as the sort. */
  trailing?: ReactNode;
}

/** The Filters button, a chip for each filter on, Clear all, and the sort at the end. */
export function TitleFilterRow({ buttonRef, panelId, open, onToggle, chips, onClearAll, trailing }: TitleFilterRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          open ? "bg-chrome-neutral-100 text-background" : "bg-surface-container-high text-chrome-neutral-100 hover:bg-surface-container-highest"
        }`}
      >
        <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        {getString("search_filters_button")}
        {chips.length > 0 ? (
          <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[11px] font-bold tabular-nums text-on-primary">{chips.length}</span>
        ) : null}
      </button>
      {chips.map((chip) => (
        <Chip key={chip.key} active aria-label={getString("search_filters_remove", chip.label)} onClick={chip.onRemove} className="gap-1 pe-2">
          <bdi>{chip.label}</bdi>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </Chip>
      ))}
      {chips.length > 0 ? (
        <button
          type="button"
          onClick={onClearAll}
          className="rounded-full px-2 py-1 text-sm font-medium text-chrome-neutral-400 transition-colors duration-200 ease-out hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {getString("search_filters_clear_all")}
        </button>
      ) : null}
      {trailing ? <div className="ms-auto">{trailing}</div> : null}
    </div>
  );
}
