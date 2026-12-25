import { describe, expect, it } from "vitest";

import { cardInFocus } from "./feedAutoplay";

describe("the video that plays in Home's feed", () => {
  it("is the one nearest to where one looks among those in view", () => {
    const cards = [
      { videoId: "cut", top: -100, bottom: 110 },
      { videoId: "eye", top: 250, bottom: 460 },
      { videoId: "below", top: 560, bottom: 770 },
    ];
    expect(cardInFocus(cards, 0, 800)).toBe("eye");
    expect(cardInFocus(cards.slice(0, 1), 0, 800)).toBeNull();
  });
});
