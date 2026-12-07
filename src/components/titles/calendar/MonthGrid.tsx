import type { CalendarEvent } from "../../../lib/api/titles";
import { getPlural } from "../../../lib/i18n/index";
import { dayKey } from "../../../lib/titles/calendar";
import { CalendarThumb } from "./CalendarThumb";

const SHOWN = 3;

interface MonthGridProps {
  days: Date[];
  /** The month shown; days of the months around it are dimmed. */
  month: number;
  today: string;
  selected: string | null;
  byDay: Map<string, CalendarEvent[]>;
  onSelect: (day: string) => void;
}

export function weekdayNames(days: Date[], style: "short" | "narrow"): string[] {
  return days.slice(0, 7).map((day) => day.toLocaleDateString(undefined, { weekday: style }));
}

function DayCell({ day, events, outside, today, selected, onSelect }: {
  day: Date;
  events: CalendarEvent[];
  outside: boolean;
  today: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const label = `${day.toLocaleDateString(undefined, { dateStyle: "full" })}, ${getPlural("titles_calendar_releases", events.length)}`;
  const more = events.length - SHOWN;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={label}
      aria-pressed={selected}
      aria-current={today ? "date" : undefined}
      className={`flex min-h-16 min-w-0 flex-col gap-1.5 rounded-xl p-1.5 text-start transition-colors duration-200 ease-out @lg:min-h-28 @lg:p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        selected ? "bg-surface-container-high ring-1 ring-chrome-neutral-700" : "hover:bg-surface-container"
      } ${outside ? "opacity-45" : ""}`}
    >
      <span
        className={`grid h-7 w-7 place-items-center rounded-full text-sm tabular-nums ${
          today ? "bg-primary font-bold text-on-primary" : "font-medium text-chrome-neutral-200"
        }`}
      >
        {day.getDate()}
      </span>
      {events.length > 0 ? (
        <>
          {/* Narrow: a count, with an accent dot when one of the viewer's titles is in it. */}
          <span className="flex items-center gap-1 @lg:hidden">
            <span className="rounded-full bg-surface-container-highest px-1.5 text-xs tabular-nums text-chrome-neutral-200">{events.length}</span>
            {events.some((e) => e.mine) ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
          </span>
          <span className="hidden min-w-0 flex-col gap-1 @lg:flex">
            <span className="flex gap-1">
              {events.slice(0, SHOWN).map((event) => (
                <CalendarThumb key={event.id} event={event} className="w-[30%] max-w-14" />
              ))}
            </span>
            {more > 0 ? <span className="truncate text-xs tabular-nums text-chrome-neutral-400">{getPlural("titles_calendar_more", more)}</span> : null}
          </span>
        </>
      ) : null}
    </button>
  );
}

/** Six weeks of days, each with its releases' posters and a count when there are more. */
export function MonthGrid({ days, month, today, selected, byDay, onSelect }: MonthGridProps) {
  return (
    <div className="@container">
      <div className="grid grid-cols-7 gap-1 pb-1" aria-hidden="true">
        {weekdayNames(days, "short").map((name, i) => (
          <span key={name + i} className="truncate px-2 text-xs font-medium uppercase text-chrome-neutral-500">
            <span className="hidden @lg:inline">{name}</span>
            <span className="@lg:hidden">{weekdayNames(days, "narrow")[i]}</span>
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((day) => {
          const key = dayKey(day);
          return (
            <DayCell
              key={key}
              day={day}
              events={byDay.get(key) ?? []}
              outside={day.getMonth() !== month}
              today={key === today}
              selected={key === selected}
              onSelect={() => onSelect(key)}
            />
          );
        })}
      </div>
    </div>
  );
}
