import { describe, expect, it } from "vitest";

import { parseWatchButtons, serializeWatchButtons } from "./watchButtons";

describe("the buttons under a video", () => {
  it("keep their order and which are hidden", () => {
    const value = "share,-like,listen,save,download,note,-watched";
    expect(serializeWatchButtons(parseWatchButtons(value))).toBe(value);
  });

  it("gain one that came with an update, and drop what no longer exists or comes twice", () => {
    expect(serializeWatchButtons(parseWatchButtons("like,gone,like,-share"))).toBe("like,-share,listen,save,download,note,watched");
  });
});
