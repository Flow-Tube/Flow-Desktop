import { describe, expect, it } from "vitest";

import type { TitleFacts } from "../api/titleFacts";
import { NO_PICK_FILTERS, decadesOf, fits, pickOne, runtimeChoices, type PickCandidate } from "./pickForMe";

const item = (id: string, kind: "movie" | "tv", year: number | null): PickCandidate => ({ id, kind, tmdb: 1, title: id, year, poster: null, addedAt: 0 });
const facts = (extra: Partial<TitleFacts>): TitleFacts => ({ runtime: 95, genres: [35], companies: [], language: "en", year: 2019, score: 7, providers: [8], ...extra });

describe("pick for me", () => {
  it("filters by kind, decade, runtime, genre and services", () => {
    const film = item("m", "movie", 1994);
    const mine = new Set([8]);
    expect(fits(film, undefined, NO_PICK_FILTERS, mine)).toBe(true);
    expect(fits(film, undefined, { ...NO_PICK_FILTERS, kind: "tv" }, mine)).toBe(false);
    expect(fits(film, undefined, { ...NO_PICK_FILTERS, decade: 1990 }, mine)).toBe(true);
    expect(fits(film, undefined, { ...NO_PICK_FILTERS, decade: 2000 }, mine)).toBe(false);
    expect(fits(film, facts({}), { ...NO_PICK_FILTERS, maxRuntime: 90 }, mine)).toBe(false);
    expect(fits(film, facts({}), { ...NO_PICK_FILTERS, maxRuntime: 120, genre: 35, myServices: true }, mine)).toBe(true);
    expect(fits(film, facts({}), { ...NO_PICK_FILTERS, myServices: true }, new Set([9]))).toBe(false);
    expect(fits(film, undefined, { ...NO_PICK_FILTERS, genre: 35 }, mine), "unknown facts can't pass").toBe(false);
  });

  it("never picks the same title twice in a session", () => {
    const all = [item("a", "movie", null), item("b", "movie", null)];
    expect(pickOne(all, new Set(), () => 0.99)?.id).toBe("b");
    expect(pickOne(all, new Set(["b"]), () => 0.99)?.id).toBe("a");
    expect(pickOne(all, new Set(["a", "b"]))).toBeNull();
  });

  it("offers episode lengths when only shows are wanted, and decades newest first", () => {
    expect(runtimeChoices("tv")).toEqual([30, 60]);
    expect(runtimeChoices(null)).toEqual([90, 120]);
    expect(decadesOf([item("a", "movie", 1994), item("b", "tv", 2019), item("c", "movie", 1999)])).toEqual([2010, 1990]);
  });
});
