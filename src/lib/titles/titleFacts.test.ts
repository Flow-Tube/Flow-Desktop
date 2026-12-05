import { describe, expect, it } from "vitest";

import type { MovieDetails } from "../api/titles";
import { enumWords, titleFacts } from "./titleFacts";

const movie = {
  id: "title:m438631", kind: "movie", tmdb: 438631, title: "Dune", originalTitle: "Dune", year: 2021, overview: "", poster: null, backdrop: null,
  rating: 7.8, tagline: "", releaseDate: "2021-09-15",
    localRelease: null, runtimeMin: 155, genres: [], imdb: null, originalLanguage: "en", originCountries: [],
  titles: [], certification: null, aboveLimit: false, recommendations: [], cast: [], logo: null, trailer: null, keywords: [], similar: [], collection: null,
  crew: [
    { id: 1, name: "Denis Villeneuve", job: "Director", department: "Directing", profile: null },
    { id: 1, name: "Denis Villeneuve", job: "Screenplay", department: "Writing", profile: null },
    { id: 2, name: "Jon Spaihts", job: "Screenplay", department: "Writing", profile: null },
    { id: 3, name: "Hans Zimmer", job: "Original Music Composer", department: "Sound", profile: null },
  ],
  companies: [{ id: 1, name: "Legendary Pictures", logo: null }], networks: [], spokenLanguages: ["English"], countries: ["United States of America"],
  budget: 165_000_000, revenue: null, watch: { link: null, stream: [], free: [], ads: [], rentOrBuy: [] }, seasonCount: null, lastAirDate: null, voteCount: 12_345,
} as MovieDetails;

describe("titleFacts", () => {
  it("lists what is known and leaves the rest out", () => {
    const facts = Object.fromEntries(titleFacts(movie, null).map((row) => [row.label, row.value]));
    expect(facts["Directed by"]).toBe("Denis Villeneuve");
    expect(facts["Written by"]).toBe("Denis Villeneuve, Jon Spaihts");
    expect(facts["Music"]).toBe("Hans Zimmer");
    expect(facts["Budget"]).toBe("$165M");
    expect(facts["TMDB rating"]).toBe("7.8 from 12,345 votes");
    expect(facts["Box office"]).toBeUndefined();
    expect(facts["Original title"]).toBeUndefined();
  });

  it("reads AniList's words", () => {
    expect(enumWords("LIGHT_NOVEL")).toBe("Light novel");
    const facts = Object.fromEntries(
      titleFacts(movie, { anilist: 1, mal: null, format: "MOVIE", status: null, episodes: null, durationMin: null, season: "FALL", seasonYear: 2021,
        source: "ORIGINAL", score: 82, popularity: null, studios: ["Studio A"], tags: [], characters: [], related: [], url: null }).map((r) => [r.label, r.value]),
    );
    expect([facts["AniList score"], facts["Season"], facts["Studios"]]).toEqual(["82%", "Fall 2021", "Studio A"]);
  });

  it("links directors, studios and AniList studios that TMDB also lists", () => {
    const parts = (rows: ReturnType<typeof titleFacts>, label: string) => rows.find((row) => row.label === label)?.parts;
    const plain = titleFacts(movie, null);
    expect(parts(plain, "Directed by")).toEqual([{ text: "Denis Villeneuve", to: "/titles/person/1" }]);
    expect(parts(plain, "Studios")).toEqual([{ text: "Legendary Pictures", to: "/titles/company/1" }]);
    const anime = titleFacts(movie, { anilist: 1, mal: null, format: null, status: null, episodes: null, durationMin: null, season: null, seasonYear: null,
      source: null, score: null, popularity: null, studios: ["legendary pictures", "Studio B"], tags: [], characters: [], related: [], url: null });
    expect(parts(anime, "Studios")).toEqual([{ text: "legendary pictures", to: "/titles/company/1" }, { text: "Studio B" }]);
  });
});
