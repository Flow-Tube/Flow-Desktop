import { describe, expect, it } from "vitest";

import { cardThumbnail } from "./cardThumbnail";

const FRAME = "https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=dQw4w9WgXcQ&time=50";
const none = { url: null, youTubeFrames: false };

describe("cardThumbnail", () => {
  it("leaves the card alone with thumbnails only off", () => {
    expect(cardThumbnail({}, none, false, false)).toEqual({ url: null, youTubeFrames: false, hold: false });
    expect(cardThumbnail({}, { url: FRAME, youTubeFrames: true }, true, false)).toEqual({ url: FRAME, youTubeFrames: true, hold: false });
  });

  it("holds the empty box until DeArrow answers, so the uploader's thumbnail never flashes", () => {
    expect(cardThumbnail({}, none, false, true)).toEqual({ url: null, youTubeFrames: true, hold: true });
  });

  it("shows DeArrow's image once it answers, and YouTube's frames when it has none", () => {
    expect(cardThumbnail({}, { url: FRAME, youTubeFrames: true }, true, true)).toEqual({ url: FRAME, youTubeFrames: true, hold: false });
    expect(cardThumbnail({}, none, true, true)).toEqual({ url: null, youTubeFrames: true, hold: false });
  });

  it("keeps the own image of Shorts, live and upcoming videos, local files and channels", () => {
    for (const video of [{ isShort: true }, { isLive: true }, { isUpcoming: true }, { isLocalFile: true }, { isChannel: true }]) {
      expect(cardThumbnail(video, none, false, true)).toEqual({ url: null, youTubeFrames: false, hold: false });
    }
  });
});
