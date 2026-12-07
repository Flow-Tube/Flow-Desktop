import { CalendarDays, ChevronLeft, ChevronRight, Download, ListOrdered, Rows3 } from "lucide-react";

import type { CalendarEventKind } from "../../../lib/api/titles";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { CALENDAR_KINDS, type CalendarFilters, type CalendarView } from "../../../lib/titles/calendar";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { SegmentedControl } from "../../ui/SegmentedControl";
import { KIND_LABELS } from "./CalendarEventList";

const STEP_LABELS: Record<CalendarView, [StringKey, StringKey]> = {
  month: ["titles_calendar_previous_month", "titles_calendar_next_month"],
  week: ["titles_calendar_previous_week", "titles_calendar_next_week"],
  agenda: ["titles_calendar_previous_days", "titles_calendar_next_days"],
};

const STEP = "grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-300 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

interface CalendarToolbarProps {
  period: string;
  view: CalendarView;
  filters: CalendarFilters;
  loading: boolean;
  exporting: boolean;
  onStep: (direction: 1 | -1) => void;
  onToday: () => void;
  onView: (view: CalendarView) => void;
  onFilters: (filters: CalendarFilters) => void;
  onExport: () => void;
}

/** The page's title row and its controls: the period, the view, whose releases and which kinds. */
export function CalendarToolbar({ period, view, filters, loading, exporting, onStep, onToday, onView, onFilters, onExport }: CalendarToolbarProps) {
  const [previous, next] = STEP_LABELS[view];
  const toggleKind = (kind: CalendarEventKind) => {
    const on = filters.kinds.includes(kind);
    // The last kind stays on: no kind at all would only ever show an empty page.
    if (on && filters.kinds.length === 1) return;
    onFilters({ ...filters, kinds: on ? filters.kinds.filter((k) => k !== kind) : CALENDAR_KINDS.filter((k) => k === kind || filters.kinds.includes(k)) });
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">{getString("titles_calendar")}</h1>
        <Button variant="tonal" size="md" onClick={onExport} disabled={exporting} className="focus-visible:ring-2 focus-visible:ring-primary">
          <Download className="h-4 w-4" />
          {getString("titles_calendar_export")}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-center gap-1">
          <button type="button" aria-label={getString(previous)} title={getString(previous)} onClick={() => onStep(-1)} className={STEP}>
            <ChevronLeft className="h-5 w-5 rtl:-scale-x-100" />
          </button>
          <Button variant="outline" size="sm" onClick={onToday} className="focus-visible:ring-2 focus-visible:ring-primary">
            {getString("titles_calendar_today")}
          </Button>
          <button type="button" aria-label={getString(next)} title={getString(next)} onClick={() => onStep(1)} className={STEP}>
            <ChevronRight className="h-5 w-5 rtl:-scale-x-100" />
          </button>
          <h2 aria-live="polite" aria-busy={loading} className={`ms-2 text-lg font-semibold text-chrome-neutral-100 transition-opacity duration-200 ease-out ${loading ? "opacity-60" : ""}`}>
            {period}
          </h2>
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <SegmentedControl
            label={getString("titles_calendar_view")}
            value={view}
            onChange={onView}
            options={[
              { value: "month", label: getString("titles_calendar_month"), icon: <CalendarDays className="h-4 w-4" /> },
              { value: "week", label: getString("titles_calendar_week"), icon: <Rows3 className="h-4 w-4" /> },
              { value: "agenda", label: getString("titles_calendar_agenda"), icon: <ListOrdered className="h-4 w-4" /> },
            ]}
          />
          <SegmentedControl
            label={getString("titles_calendar_scope")}
            value={filters.scope}
            onChange={(scope) => onFilters({ ...filters, scope })}
            options={[
              { value: "all", label: getString("titles_calendar_everything") },
              { value: "mine", label: getString("titles_calendar_mine") },
            ]}
          />
          <div role="group" aria-label={getString("titles_calendar_kinds")} className="flex items-center gap-1.5">
            {CALENDAR_KINDS.map((kind) => (
              <Chip key={kind} active={filters.kinds.includes(kind)} aria-pressed={filters.kinds.includes(kind)} onClick={() => toggleKind(kind)}>
                {getString(KIND_LABELS[kind])}
              </Chip>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
