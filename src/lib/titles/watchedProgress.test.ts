import { describe, expect, it } from "vitest";

import type { LibraryEntry, PersonCredit, TitleSummary } from "../api/titles";
import type { TitleFacts } from "../api/titleFacts";
import { companyProgress, completedIds, personFilms, progressOf } from "./watchedProgress";

const title = (id: string, kind: "movie" | "tv" = "movie") => ({ id, kind }) as TitleSummary;
const credit = (id: string, department: string, role: string, date: string | null, kind: "movie" | "tv" = "movie"): PersonCredit => ({
  title: title(id, kind),
  department,
  role,
  episodes: null,
  date,
});
const entry = (id: string, status: LibraryEntry["status"], kind: "movie" | "tv" = "movie") => ({ id, kind, status }) as LibraryEntry;
const facts = (companies: number[], runtime: number | null = 120) => ({ companies, runtime }) as TitleFacts;

describe("personFilms", () => {
  const credits = [
    credit("movie:1", "Directing", "Director", "2010-07-16"),
    credit("movie:1", "Writing", "Screenplay", "2010-07-16"),
    credit("movie:2", "Directing", "Assistant Director", "1998-01-01"),
    credit("movie:3", "Directing", "Director", "2027-07-17"),
    credit("tv:4", "Directing", "Director", "2015-01-01", "tv"),
    credit("movie:5", "Directing", "Director", null),
    credit("movie:6", "Directing", "Director", "2023-07-21"),
  ];

  it("keeps released films they directed, once each", () => {
    expect([...personFilms(credits, "Directing", "2026-12-04")]).toEqual(["movie:1", "movie:6"]);
  });

  it("keeps every film in another department", () => {
    expect([...personFilms(credits, "Writing", "2026-12-04")]).toEqual(["movie:1"]);
  });
});

describe("progressOf", () => {
  it("counts only finished titles, and shows nothing before the first", () => {
    const library = [entry("movie:1", "completed"), entry("movie:6", "watching"), entry("tv:4", "completed", "tv")];
    const completed = completedIds(library, "movie");
    expect(progressOf(new Set(["movie:1", "movie:6"]), completed)).toEqual({ watched: 1, total: 2 });
    expect(progressOf(new Set(["movie:6"]), completed)).toBeNull();
  });
});

describe("companyProgress", () => {
  it("counts finished titles the studio made, never past its count", () => {
    const completed = new Set(["movie:1", "movie:2", "movie:3"]);
    const byId = { "movie:1": facts([10342]), "movie:2": facts([10342, 3]), "movie:3": facts([3]) };
    expect(companyProgress(byId, completed, 10342, 24)).toEqual({ watched: 2, total: 24 });
    expect(companyProgress(byId, completed, 10342, 1)).toEqual({ watched: 1, total: 1 });
    expect(companyProgress(byId, completed, 99, 24)).toBeNull();
  });

  it("leaves finished shorts out of a feature film count", () => {
    const byId = { "movie:1": facts([1], 12), "movie:2": facts([1], 95), "movie:3": facts([1], null) };
    expect(companyProgress(byId, new Set(["movie:1", "movie:2", "movie:3"]), 1, 24, 40)).toEqual({ watched: 2, total: 24 });
  });
});
