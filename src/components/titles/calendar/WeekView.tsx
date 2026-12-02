import type { CalendarEvent } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { dayKey } from "../../../lib/titles/calendar";
import { CalendarEventList } from "./CalendarEventList";

/** Seven columns of releases on a wide page, seven stacked days on a narrow one. */
export function WeekView({ days, today, byDay }: { days: Date[]; today: string; byDay: Map<string, CalendarEvent[]> }) {
  return (
    <div className="@container">
      <ol className="grid grid-cols-1 gap-3 @4xl:grid-cols-7 @4xl:gap-2">
        {days.map((day) => {
          const key = dayKey(day);
          const events = byDay.get(key) ?? [];
          const isToday = key === today;
          return (
            <li key={key} aria-current={isToday ? "date" : undefined} className="flex min-w-0 flex-col gap-2 rounded-2xl bg-surface-container-low p-2">
              <p className="flex items-baseline gap-2 px-2 pt-1">
                <span className="text-xs font-medium uppercase text-chrome-neutral-500">{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
                <span
                  className={`grid h-7 min-w-7 place-items-center rounded-full px-1 text-sm tabular-nums ${isToday ? "bg-primary font-bold text-on-primary" : "font-medium text-chrome-neutral-200"}`}
                >
                  {day.getDate()}
                </span>
              </p>
              {events.length ? (
                <CalendarEventList events={events} compact />
              ) : (
                <p className="px-2 pb-1 text-xs text-chrome-neutral-500">{getString("titles_calendar_day_empty")}</p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
