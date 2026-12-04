import { describe, expect, it } from "vitest";

import { deArrowThumbnail, type DeArrowOverride } from "./foss";

const ID = "dQw4w9WgXcQ";
const frame = (time: number) => `https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=${ID}&time=${time}`;
const answer = (fields: Partial<DeArrowOverride>): DeArrowOverride => ({
  title: null,
  thumbnailUrl: null,
  hasThumbnailEntry: false,
  randomTime: 0.25,
  videoDuration: 200,
  ...fields,
});

describe("deArrowThumbnail", () => {
  it("shows a submitted thumbnail whatever the frame switch says", () => {
    const submitted = answer({ thumbnailUrl: frame(42), hasThumbnailEntry: true, randomTime: null });
    expect(deArrowThumbnail(ID, submitted, { randomFrame: false })).toBe(frame(42));
  });

  it("keeps YouTube's thumbnail when keeping the original won", () => {
    expect(deArrowThumbnail(ID, answer({ hasThumbnailEntry: true }), { randomFrame: true })).toBeNull();
  });

  it("shows the frame at the random time only with the switch on", () => {
    expect(deArrowThumbnail(ID, answer({}), { randomFrame: true })).toBe(frame(50));
    expect(deArrowThumbnail(ID, answer({}), { randomFrame: false })).toBeNull();
  });

  it("places the frame by the card's length when DeArrow doesn't know the video's", () => {
    const fresh = answer({ videoDuration: null });
    expect(deArrowThumbnail(ID, fresh, { randomFrame: true, cardDurationSeconds: 600 })).toBe(frame(150));
    expect(deArrowThumbnail(ID, fresh, { randomFrame: true, cardDurationSeconds: 0 })).toBeNull();
    expect(deArrowThumbnail(ID, fresh, { randomFrame: true })).toBeNull();
  });

  it("has no frame for a live or upcoming video", () => {
    expect(deArrowThumbnail(ID, answer({}), { randomFrame: true, liveOrUpcoming: true })).toBeNull();
  });
});
