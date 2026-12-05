import type { CalendarEvent, CalendarEventKind } from "../api/titles";

export type CalendarView = "month" | "week" | "agenda";
export type CalendarScope = "all" | "mine";

export const CALENDAR_KINDS: CalendarEventKind[] = ["movie", "tv", "anime"];
/** Days the agenda and the .ics export cover. */
export const AGENDA_DAYS = 60;

export interface CalendarFilters {
  scope: CalendarScope;
  /** The kinds shown; all of them by default. */
  kinds: CalendarEventKind[];
}

/** A day in the viewer's own time zone as `YYYY-MM-DD`. */
export function dayKey(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** Midnight of a `YYYY-MM-DD` day, in the viewer's own time zone. */
export function parseDay(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

export function addDays(day: Date, days: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
}

type WeekLocale = Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };

/** The first day of the week where `locale` points, 0 for Sunday; Monday when unknown. */
export function weekStartFor(locale: string): number {
  try {
    const tagged = new Intl.Locale(locale) as WeekLocale;
    const info = tagged.getWeekInfo?.() ?? tagged.weekInfo;
    return info ? info.firstDay % 7 : 1;
  } catch {
    return 1;
  }
}

function startOfWeek(day: Date, weekStart: number): Date {
  return addDays(day, -((day.getDay() - weekStart + 7) % 7));
}

/** The six weeks a month grid shows, from the week its first day falls in. */
export function monthGrid(anchor: Date, weekStart: number): Date[] {
  const first = startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1), weekStart);
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

/** The seven days of the week `anchor` falls in. */
export function weekOf(anchor: Date, weekStart: number): Date[] {
  const first = startOfWeek(anchor, weekStart);
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
}

/** The days a view shows around `anchor`. */
export function viewDays(view: CalendarView, anchor: Date, weekStart: number): Date[] {
  if (view === "month") return monthGrid(anchor, weekStart);
  if (view === "week") return weekOf(anchor, weekStart);
  return Array.from({ length: AGENDA_DAYS }, (_, i) => addDays(anchor, i));
}

/** Where prev and next go: a month, a week, or the agenda's length. */
export function stepAnchor(view: CalendarView, anchor: Date, direction: 1 | -1): Date {
  if (view === "month") return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1);
  return addDays(anchor, direction * (view === "week" ? 7 : AGENDA_DAYS));
}

/** The day an event shows on: an exact time on the viewer's own day, a TMDB date as it is. */
export function eventDay(event: CalendarEvent): string {
  return event.at !== null ? dayKey(new Date(event.at)) : event.date;
}

export function filterEvents(events: CalendarEvent[], filters: CalendarFilters): CalendarEvent[] {
  return events.filter((e) => filters.kinds.includes(e.kind) && (filters.scope === "all" || e.mine));
}

/** Events by day, the viewer's own titles first, then by time. */
export function eventsByDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const days = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const key = eventDay(event);
    const list = days.get(key);
    if (list) list.push(event);
    else days.set(key, [event]);
  }
  for (const list of days.values()) {
    list.sort((a, b) => Number(b.mine) - Number(a.mine) || (a.at ?? 0) - (b.at ?? 0));
  }
  return days;
}

/** "S2 E5" for a TMDB episode, "E9" for an anime airing, null for a movie or a show's day. */
export function episodeLabel(event: CalendarEvent): string | null {
  if (event.season !== null && event.episode !== null) return `S${event.season} E${event.episode}`;
  if (event.episode !== null) return `E${event.episode}`;
  return null;
}

/** The filters as they read in the URL, unknown values falling back to the defaults. */
export function readFilters(params: URLSearchParams): CalendarFilters {
  const scope = params.get("scope") === "mine" ? "mine" : "all";
  const asked = (params.get("kinds") ?? "").split(",").filter((k): k is CalendarEventKind => CALENDAR_KINDS.includes(k as CalendarEventKind));
  return { scope, kinds: asked.length ? asked : CALENDAR_KINDS };
}

export function readView(params: URLSearchParams): CalendarView {
  const view = params.get("view");
  return view === "week" || view === "agenda" ? view : "month";
}

function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines of at most 75 bytes, as iCalendar asks, continued with a space. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  for (const char of line) {
    const limit = parts.length === 0 ? 75 : 74;
    if (encoder.encode(current + char).length > limit) {
      parts.push(current);
      current = char;
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.join("\r\n ");
}

function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

const compactDay = (key: string) => key.replace(/-/g, "");
const ANIME_MINUTES = 30;

/**
 * An iCalendar file of the events: a whole day for a TMDB date, half an hour from the exact time
 * for an anime airing. `summary` names each event; `now` stamps them.
 */
export function toIcs(events: CalendarEvent[], summary: (event: CalendarEvent) => string, now: number): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Flow//Movies and TV//EN", "CALSCALE:GREGORIAN"];
  for (const event of events) {
    lines.push("BEGIN:VEVENT", `UID:${event.id}@flow.desktop`, `DTSTAMP:${utcStamp(now)}`);
    if (event.at !== null) {
      lines.push(`DTSTART:${utcStamp(event.at)}`, `DTEND:${utcStamp(event.at + ANIME_MINUTES * 60_000)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDay(event.date)}`, `DTEND;VALUE=DATE:${compactDay(dayKey(addDays(parseDay(event.date), 1)))}`);
    }
    lines.push(`SUMMARY:${escapeText(summary(event))}`, "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
