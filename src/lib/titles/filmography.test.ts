import { describe, expect, it } from "vitest";

import type { PersonCredit, TitleSummary } from "../api/titles";
import { creditsByYear } from "./filmography";

const title = (tmdb: number, kind: "movie" | "tv"): TitleSummary => ({ id: `t${tmdb}`, kind, tmdb, title: String(tmdb), originalTitle: "", year: null, overview: "", poster: null, backdrop: null, rating: null });
const credit = (tmdb: number, kind: "movie" | "tv", date: string | null, department = "Acting"): PersonCredit => ({ title: title(tmdb, kind), department, role: "", episodes: null, date });

describe("creditsByYear", () => {
  const credits = [credit(1, "movie", "2021-09-15"), credit(2, "tv", "2021-01-01"), credit(3, "movie", null), credit(4, "movie", "2016-01-01"), credit(5, "movie", "2019-01-01", "Directing")];

  it("groups by year, announced titles first, newest next", () => {
    expect(creditsByYear(credits, "Acting", "all").map((g) => [g.year, g.credits.map((c) => c.title.tmdb)])).toEqual([
      [null, [3]],
      ["2021", [1, 2]],
      ["2016", [4]],
    ]);
  });

  it("keeps one kind and one department", () => {
    expect(creditsByYear(credits, "Acting", "tv").map((g) => g.year)).toEqual(["2021"]);
    expect(creditsByYear(credits, "Directing", "all").map((g) => g.year)).toEqual(["2019"]);
  });
});
