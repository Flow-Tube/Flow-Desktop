import { describe, expect, it } from "vitest";

import type { CalendarEvent } from "../api/titles";
import {
  dayKey,
  eventsByDay,
  episodeLabel,
  filterEvents,
  monthGrid,
  readFilters,
  stepAnchor,
  toIcs,
  viewDays,
  weekStartFor,
} from "./calendar";

function event(over: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: "title:m1:2026-12-04",
    kind: "movie",
    title: { id: "title:m1", kind: "movie", tmdb: 1, title: "Movie", originalTitle: "Movie", year: 2026, overview: "", poster: null, backdrop: null, rating: null },
    date: "2026-12-04",
    at: null,
    season: null,
    episode: null,
    mine: false,
    status: null,
    remind: false,
    ...over,
  };
}

describe("the calendar", () => {
  it("lays a month out over six whole weeks from the week start", () => {
    const monday = monthGrid(new Date(2026, 11, 15), 1);
    expect(monday).toHaveLength(42);
    expect(dayKey(monday[0]!)).toBe("2026-11-30");
    expect(dayKey(monday[41]!)).toBe("2027-01-10");
    expect(dayKey(monthGrid(new Date(2026, 11, 15), 0)[0]!)).toBe("2026-11-29");
    expect(viewDays("week", new Date(2026, 11, 3), 1).map(dayKey)).toEqual([
      "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06",
    ]);
    expect(dayKey(stepAnchor("month", new Date(2026, 11, 31), 1))).toBe("2027-01-01");
    expect(dayKey(stepAnchor("week", new Date(2026, 11, 31), -1))).toBe("2026-12-24");
  });

  it("starts weeks where the region does", () => {
    expect(weekStartFor("en-US")).toBe(0);
    expect(weekStartFor("de-DE")).toBe(1);
    expect(weekStartFor("not a locale")).toBe(1);
  });

  it("filters by scope and kind and keeps the viewer's titles first on a day", () => {
    const mine = event({ id: "a", kind: "tv", mine: true, season: 2, episode: 5 });
    const anime = event({ id: "b", kind: "anime", episode: 9, at: new Date(2026, 11, 4, 18).getTime() });
    const movie = event({ id: "c" });
    expect(filterEvents([movie, mine, anime], { scope: "mine", kinds: ["movie", "tv", "anime"] }).map((e) => e.id)).toEqual(["a"]);
    expect(filterEvents([movie, mine, anime], { scope: "all", kinds: ["anime"] }).map((e) => e.id)).toEqual(["b"]);
    expect(eventsByDay([movie, anime, mine]).get("2026-12-04")?.map((e) => e.id)).toEqual(["a", "c", "b"]);
    expect([mine, anime, movie].map(episodeLabel)).toEqual(["S2 E5", "E9", null]);
  });

  it("reads filters from the URL with defaults for anything unknown", () => {
    expect(readFilters(new URLSearchParams(""))).toEqual({ scope: "all", kinds: ["movie", "tv", "anime"] });
    expect(readFilters(new URLSearchParams("scope=mine&kinds=anime,bogus"))).toEqual({ scope: "mine", kinds: ["anime"] });
  });

  it("writes an iCalendar file with whole days, exact times, escapes and folded lines", () => {
    const at = Date.UTC(2026, 11, 4, 15, 30);
    const ics = toIcs(
      [event({ title: { ...event({}).title, title: "Dune, Part; Three" } }), event({ id: "b", kind: "anime", at, episode: 9 })],
      (e) => `${e.title.title}${e.episode ? ` E${e.episode}` : ""}${e.kind === "anime" ? " ".repeat(80) : ""}`,
      Date.UTC(2026, 11, 1),
    );
    const lines = ics.split("\r\n");
    expect(lines).toContain("DTSTART;VALUE=DATE:20261204");
    expect(lines).toContain("DTEND;VALUE=DATE:20261205");
    expect(lines).toContain("SUMMARY:Dune\\, Part\\; Three");
    expect(lines).toContain("DTSTART:20261204T153000Z");
    expect(lines).toContain("DTEND:20261204T160000Z");
    expect(lines).toContain("UID:b@flow.desktop");
    expect(lines.every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
    expect(lines.some((line) => line.startsWith(" "))).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});
