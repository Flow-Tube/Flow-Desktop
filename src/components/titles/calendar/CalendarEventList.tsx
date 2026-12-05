import { Link } from "react-router-dom";
import { Bell } from "lucide-react";

import type { CalendarEvent, CalendarEventKind } from "../../../lib/api/titles";
import { joinIsolated } from "../../../lib/direction";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { episodeLabel } from "../../../lib/titles/calendar";
import { titlePath } from "../../../lib/titles/paths";
import { statusLabel } from "../tracker/trackStatus";
import { CalendarThumb } from "./CalendarThumb";

export const KIND_LABELS: Record<CalendarEventKind, StringKey> = {
  movie: "titles_section_movies",
  tv: "titles_section_shows",
  anime: "titles_anime",
};

/** What a line says under the title: the episode or the release, the kind, the time. */
export function eventDetail(event: CalendarEvent): string {
  const time = event.at !== null ? new Date(event.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : null;
  const what = episodeLabel(event) ?? (event.kind === "movie" ? getString("titles_calendar_release") : null);
  return joinIsolated([what, getString(event.kind === "movie" ? "titles_kind_movie" : event.kind === "anime" ? "titles_anime" : "titles_kind_tv"), time]);
}

function MineBadge({ event }: { event: CalendarEvent }) {
  if (!event.mine) return null;
  if (event.status === "plan" || event.status === "watching") {
    return (
      <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">{statusLabel(event.status)}</span>
    );
  }
  return (
    <span title={getString("titles_calendar_reminder")} className="shrink-0 text-primary">
      <Bell className="h-4 w-4" aria-label={getString("titles_calendar_reminder")} />
    </span>
  );
}

/** One day's releases, each opening its title. */
export function CalendarEventList({ events, compact = false }: { events: CalendarEvent[]; compact?: boolean }) {
  return (
    <ul className="flex flex-col gap-1">
      {events.map((event) => (
        <li key={event.id}>
          <Link
            to={titlePath(event.title.kind, event.title.tmdb)}
            title={event.mine ? getString("titles_calendar_yours") : undefined}
            className="flex min-w-0 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <CalendarThumb event={event} className={compact ? "w-8" : "w-10"} />
            <span className="min-w-0 flex-1">
              <span dir="auto" className={`block text-sm font-medium text-chrome-neutral-100 ${compact ? "line-clamp-2" : "truncate"}`}>
                {event.title.title}
              </span>
              <span className="block truncate text-xs tabular-nums text-chrome-neutral-400">{eventDetail(event)}</span>
            </span>
            {compact ? null : <MineBadge event={event} />}
          </Link>
        </li>
      ))}
    </ul>
  );
}
