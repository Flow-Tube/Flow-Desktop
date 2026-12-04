import { describe, expect, it } from "vitest";

import { deArrowThumbnail, type DeArrowOverride } from "./foss";

const shown = (...args: Parameters<typeof deArrowThumbnail>) => deArrowThumbnail(...args).url;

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
    expect(shown(ID, submitted, { randomFrame: false })).toBe(frame(42));
  });

  it("keeps YouTube's thumbnail when keeping the original won", () => {
    expect(shown(ID, answer({ hasThumbnailEntry: true }), { randomFrame: true })).toBeNull();
  });

  it("shows the frame at the random time only with the switch on", () => {
    expect(shown(ID, answer({}), { randomFrame: true })).toBe(frame(50));
    expect(shown(ID, answer({}), { randomFrame: false })).toBeNull();
  });

  it("places the frame by the card's length when DeArrow doesn't know the video's", () => {
    const fresh = answer({ videoDuration: null });
    expect(shown(ID, fresh, { randomFrame: true, cardDurationSeconds: 600 })).toBe(frame(150));
    expect(shown(ID, fresh, { randomFrame: true, cardDurationSeconds: 0 })).toBeNull();
    expect(shown(ID, fresh, { randomFrame: true })).toBeNull();
  });

  it("wants YouTube's own frames until DeArrow's image shows, or when it can't be placed", () => {
    const frames = (fields: Partial<DeArrowOverride>, randomFrame = true) =>
      deArrowThumbnail(ID, answer(fields), { randomFrame }).youTubeFrames;
    expect(frames({})).toBe(true);
    expect(frames({ videoDuration: null })).toBe(true);
    expect(frames({ thumbnailUrl: frame(42), hasThumbnailEntry: true }, false)).toBe(true);
    expect(frames({ hasThumbnailEntry: true })).toBe(false);
    expect(frames({}, false)).toBe(false);
    expect(deArrowThumbnail(ID, answer({}), { randomFrame: true, liveOrUpcoming: true }).youTubeFrames).toBe(false);
    expect(deArrowThumbnail(ID, null, { randomFrame: true }).youTubeFrames).toBe(false);
  });

  it("has no frame for a live or upcoming video", () => {
    expect(shown(ID, answer({}), { randomFrame: true, liveOrUpcoming: true })).toBeNull();
  });
});
