import { describe, expect, it } from "vitest";

import { posterColorSample } from "./posterColor";

describe("posterColorSample", () => {
  it("reads another size than the one the card shows", () => {
    expect(posterColorSample("https://image.tmdb.org/t/p/w342/abc.jpg")).toBe("https://image.tmdb.org/t/p/w92/abc.jpg");
    expect(posterColorSample("https://image.tmdb.org/t/p/w92/abc.jpg")).toBe("https://image.tmdb.org/t/p/w154/abc.jpg");
    expect(posterColorSample("https://s4.anilist.co/file/anilistcdn/media/anime/cover/extraLarge/bx21.jpg")).toBe(
      "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx21.jpg",
    );
  });

  it("keeps other addresses", () => {
    expect(posterColorSample("https://example.com/p.jpg")).toBe("https://example.com/p.jpg");
    expect(posterColorSample(null)).toBeNull();
  });
});
