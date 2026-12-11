import { describe, expect, it } from "vitest";

import { isUnaskedStart } from "./unaskedStart";

describe("isUnaskedStart", () => {
  it("flags a start while the player wants to stay paused", () => {
    expect(isUnaskedStart({ wanted: false, storePlaying: false, switchingSource: false })).toBe(true);
  });

  it("allows a start the player asked for", () => {
    expect(isUnaskedStart({ wanted: true, storePlaying: false, switchingSource: false })).toBe(false);
  });

  it("allows a start the store asked for before the player caught up", () => {
    // The resume after a source switch and dash.js autoplay check the store as well as the flag.
    expect(isUnaskedStart({ wanted: false, storePlaying: true, switchingSource: false })).toBe(false);
  });

  it("leaves a source switch alone", () => {
    expect(isUnaskedStart({ wanted: false, storePlaying: false, switchingSource: true })).toBe(false);
  });
});
