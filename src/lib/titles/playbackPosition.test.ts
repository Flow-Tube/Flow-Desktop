import { describe, expect, it } from "vitest";

import { onPlaying, onSeeked, onTime, startPosition } from "./playbackPosition";

describe("playback position", () => {
  it("keeps the start position until playback gets there", () => {
    const position = startPosition(1948);
    // The engine reports 0 while it loads, then fails before the first frame.
    onTime(position, 0, 3797);
    expect(position).toMatchObject({ sec: 1948, durationSec: 3797, reached: false });
    onPlaying(position, 1948.2, 3797);
    onTime(position, 1960, 3797);
    expect(position).toMatchObject({ sec: 1960, reached: true });
  });

  it("follows a seek made after playback began, even before the start", () => {
    const position = startPosition(600);
    onPlaying(position, 0, 6000);
    expect(position.reached).toBe(false);
    onSeeked(position, 30, 6000);
    expect(position).toMatchObject({ sec: 30, reached: true });
  });

  it("ignores the engine's own start seek as a viewer's choice", () => {
    const position = startPosition(600);
    onSeeked(position, 0, 6000);
    expect(position).toMatchObject({ sec: 600, reached: false });
  });

  it("is reached at once from the beginning", () => {
    const position = startPosition(0);
    onTime(position, 3, 100);
    expect(position).toMatchObject({ sec: 3, reached: true });
  });
});
