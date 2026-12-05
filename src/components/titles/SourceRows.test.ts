import { describe, expect, it } from "vitest";

import type { SectionItem } from "../../lib/api/mediaExt";
import { sectionBadge } from "./SourceRows";

const item = (over: Partial<SectionItem>): SectionItem => ({
  id: "title:t1", kind: "tv", tmdb: 1, title: "T", originalTitle: "T", year: null, overview: "", poster: null, backdrop: null, rating: null,
  episode: null, audioLangs: [], subLangs: [], ...over,
});

describe("sectionBadge", () => {
  it("names the episode and the version", () => {
    expect(sectionBadge(item({ episode: 9, audioLangs: ["it"] }))).toBe("⁨Ep 9⁩ · ⁨Dub IT⁩");
    expect(sectionBadge(item({ subLangs: ["es"] }))).toBe("⁨Sub ES⁩");
    // AnimeUnity's subbed rows name the original Japanese audio too.
    expect(sectionBadge(item({ episode: 9, audioLangs: ["ja"], subLangs: ["it"] }))).toBe("\u2068Ep 9\u2069 · \u2068Sub IT\u2069");
    expect(sectionBadge(item({}))).toBeNull();
  });
});
