import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarX2, TriangleAlert } from "lucide-react";

import { CalendarEventList } from "../components/titles/calendar/CalendarEventList";
import { CalendarToolbar } from "../components/titles/calendar/CalendarToolbar";
import { MonthGrid } from "../components/titles/calendar/MonthGrid";
import { WeekView } from "../components/titles/calendar/WeekView";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { NoticeBanner } from "../components/ui/NoticeBanner";
import { writeCalendarFile } from "../lib/api/files";
import { getTitleCalendar, type CalendarEvent } from "../lib/api/titles";
import { pickSaveFile } from "../lib/dialogs";
import { getString } from "../lib/i18n/index";
import {
  AGENDA_DAYS,
  addDays,
  dayKey,
  episodeLabel,
  eventDay,
  eventsByDay,
  filterEvents,
  parseDay,
  readFilters,
  readView,
  stepAnchor,
  toIcs,
  viewDays,
  weekStartFor,
  type CalendarFilters,
  type CalendarView,
} from "../lib/titles/calendar";
import { useTitleCalendar } from "../lib/titles/useTitleCalendar";
import { useUiStore } from "../store/useUiStore";

const DAY_HEADING = "text-sm font-semibold text-chrome-neutral-200";

function periodLabel(view: CalendarView, anchor: Date, days: Date[]): string {
  if (view === "month") return anchor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  // formatRange is in every engine the app runs on, but not in the TypeScript lib it targets.
  const format = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }) as Intl.DateTimeFormat & {
    formatRange: (start: Date, end: Date) => string;
  };
  return format.formatRange(days[0]!, days[days.length - 1]!);
}

const fullDay = (key: string) => parseDay(key).toLocaleDateString(undefined, { dateStyle: "full" });
const icsSummary = (event: CalendarEvent) => [event.title.title, episodeLabel(event)].filter(Boolean).join(" ");

function DayPanel({ day, events }: { day: string; events: CalendarEvent[] }) {
  return (
    <section aria-label={fullDay(day)} className="flex flex-col gap-2 rounded-3xl bg-surface-container-low p-3 xl:sticky xl:top-0 xl:self-start">
      <h3 className={`px-2 pt-1 ${DAY_HEADING}`}>{fullDay(day)}</h3>
      {events.length ? <CalendarEventList events={events} /> : <p className="px-2 pb-2 text-sm text-chrome-neutral-500">{getString("titles_calendar_day_empty")}</p>}
    </section>
  );
}

function Agenda({ days, byDay }: { days: Date[]; byDay: Map<string, CalendarEvent[]> }) {
  return (
    <ol className="flex flex-col gap-5">
      {days.map((day) => {
        const key = dayKey(day);
        const events = byDay.get(key);
        if (!events?.length) return null;
        return (
          <li key={key} className="flex flex-col gap-1">
            <h3 className={`px-2 ${DAY_HEADING}`}>{fullDay(key)}</h3>
            <CalendarEventList events={events} />
          </li>
        );
      })}
    </ol>
  );
}

/** Upcoming movies, episodes and anime by day, with the viewer's own titles marked (Q6). */
export default function TitlesCalendar() {
  const [params, setParams] = useSearchParams();
  const view = readView(params);
  const filters = useMemo(() => readFilters(params), [params]);
  const weekStart = useMemo(() => weekStartFor(navigator.language), []);
  const today = dayKey(new Date());
  const [anchor, setAnchor] = useState(() => parseDay(today));
  const [selected, setSelected] = useState(today);
  const [exporting, setExporting] = useState(false);

  const days = useMemo(() => viewDays(view, anchor, weekStart), [view, anchor, weekStart]);
  const calendar = useTitleCalendar(dayKey(days[0]!), dayKey(days[days.length - 1]!));
  const byDay = useMemo(() => eventsByDay(filterEvents(calendar.data?.events ?? [], filters)), [calendar.data, filters]);
  const shown = days.reduce((count, day) => count + (byDay.get(dayKey(day))?.length ?? 0), 0);

  const update = (next: { view?: CalendarView; filters?: CalendarFilters }) => {
    const v = next.view ?? view;
    const f = next.filters ?? filters;
    const query: Record<string, string> = {};
    if (v !== "month") query.view = v;
    if (f.scope !== "all") query.scope = f.scope;
    if (f.kinds.length < 3) query.kinds = f.kinds.join(",");
    setParams(query, { replace: true });
  };
  const step = (direction: 1 | -1) => {
    const next = stepAnchor(view, anchor, direction);
    setAnchor(next);
    setSelected(dayKey(next));
  };
  const goToday = () => {
    setAnchor(parseDay(today));
    setSelected(today);
  };

  const exportIcs = async () => {
    const toast = useUiStore.getState().showToast;
    setExporting(true);
    try {
      const from = today;
      const to = dayKey(addDays(parseDay(today), AGENDA_DAYS - 1));
      const range = await getTitleCalendar(from, to);
      const events = filterEvents(range.events, filters).filter((e) => eventDay(e) >= from && eventDay(e) <= to);
      if (!events.length) {
        toast({ message: getString("titles_calendar_export_empty") });
        return;
      }
      const path = await pickSaveFile(getString("titles_calendar_export_title"), "flow-calendar.ics", [{ name: "iCalendar", extensions: ["ics"] }]);
      if (!path) return;
      await writeCalendarFile(path, toIcs(events, icsSummary, Date.now()));
      toast({ variant: "success", message: getString("titles_calendar_exported") });
    } catch (error) {
      console.error("Failed to export the calendar", error);
      toast({ variant: "error", message: getString("titles_calendar_export_failed") });
    } finally {
      setExporting(false);
    }
  };

  const empty = calendar.current && shown === 0;
  const emptyState = (
    <EmptyState
      icon={CalendarX2}
      title={getString(filters.scope === "mine" ? "titles_calendar_mine_empty_title" : "titles_calendar_empty_title")}
      body={getString(filters.scope === "mine" ? "titles_calendar_mine_empty_body" : "titles_calendar_empty_body")}
    />
  );

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 pb-20">
        <CalendarToolbar
          period={periodLabel(view, anchor, days)}
          view={view}
          filters={filters}
          loading={!calendar.current && !calendar.failed}
          exporting={exporting}
          onStep={step}
          onToday={goToday}
          onView={(next) => update({ view: next })}
          onFilters={(next) => update({ filters: next })}
          onExport={() => void exportIcs()}
        />
        {calendar.current && calendar.data?.incomplete ? (
          <NoticeBanner icon={<TriangleAlert className="h-5 w-5" />} message={getString("titles_calendar_incomplete")} actionLabel={getString("retry")} onAction={calendar.reload} />
        ) : null}
        {calendar.failed && !calendar.current ? (
          <EmptyState icon={CalendarX2} title={getString("titles_calendar_failed")}>
            <Button variant="tonal" onClick={calendar.reload}>
              {getString("retry")}
            </Button>
          </EmptyState>
        ) : view === "month" ? (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <MonthGrid days={days} month={anchor.getMonth()} today={today} selected={selected} byDay={byDay} onSelect={setSelected} />
            {empty ? emptyState : <DayPanel day={selected} events={byDay.get(selected) ?? []} />}
          </div>
        ) : view === "week" ? (
          <>
            <WeekView days={days} today={today} byDay={byDay} />
            {empty ? emptyState : null}
          </>
        ) : empty ? (
          emptyState
        ) : (
          <Agenda days={days} byDay={byDay} />
        )}
      </div>
    </div>
  );
}
