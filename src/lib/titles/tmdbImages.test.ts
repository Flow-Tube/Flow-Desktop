import { describe, expect, it } from "vitest";

import { posterAtWidth, wantsLargeBackdrop } from "./tmdbImages";

const POSTER = "https://image.tmdb.org/t/p/w342/abc.jpg";

describe("posterAtWidth", () => {
  it("picks the smallest TMDB width that covers the drawn card", () => {
    expect(posterAtWidth(POSTER, 180, 1)).toBe("https://image.tmdb.org/t/p/w185/abc.jpg");
    expect(posterAtWidth(POSTER, 180, 2)).toBe("https://image.tmdb.org/t/p/w342/abc.jpg");
    expect(posterAtWidth(POSTER, 36, 2)).toBe("https://image.tmdb.org/t/p/w92/abc.jpg");
    expect(posterAtWidth(POSTER, 300, 2)).toBe("https://image.tmdb.org/t/p/w780/abc.jpg");
  });

  it("caps at TMDB's widest sized poster", () => {
    expect(posterAtWidth(POSTER, 1000, 2)).toBe("https://image.tmdb.org/t/p/w780/abc.jpg");
  });

  it("leaves other images alone", () => {
    expect(posterAtWidth(null)).toBeNull();
    expect(posterAtWidth("https://image.tmdb.org/t/p/original/abc.jpg", 36, 1)).toBe("https://image.tmdb.org/t/p/original/abc.jpg");
    const anilist = "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/x.jpg";
    expect(posterAtWidth(anilist, 36, 1)).toBe(anilist);
  });
});

describe("wantsLargeBackdrop", () => {
  it("asks for the original only past w1280's reach", () => {
    expect(wantsLargeBackdrop(1280, 1)).toBe(false);
    expect(wantsLargeBackdrop(1280, 2)).toBe(true);
  });
});
