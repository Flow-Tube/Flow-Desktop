import { describe, expect, it } from "vitest";
import { SAME_AS_VIDEOS, defaultSpeedChoices, formatPlaybackRate, shortsSpeedChoices, shortsSpeedRule } from "./playerRuntime";
import { SETTINGS } from "./schema";
import { getSettingDefinition, normalizeSettingValue, validateSettingValue } from "./values";

const speed = getSettingDefinition(SETTINGS.PLAYBACK_SPEED);
const kept = (value: string) => !validateSettingValue(speed, value).usedFallback;

describe("the saved playback speed", () => {
  it("keeps a speed from the slider or a custom preset, not only the listed ones", () => {
    for (const value of ["1.35", "1.1", "2.25", "0.25", "4.0", "1.5", "1.0"]) expect(kept(value)).toBe(true);
  });

  it("keeps every speed the player can pick, written as it saves them", () => {
    for (let step = 25; step <= 400; step += 1) expect(kept(formatPlaybackRate(step / 100))).toBe(true);
  });

  it("refuses speeds the player can't play", () => {
    for (const value of ["0.2", "5.0", "1", "fast", ""]) expect(kept(value)).toBe(false);
  });

  it("reads values saved before as the same speed", () => {
    for (const value of ["0.25", "0.5", "1.0", "2.0", "3.0", "4.0"]) {
      expect(normalizeSettingValue(speed, value)).toEqual({ value, usedFallback: false });
    }
  });
});

describe("defaultSpeedChoices", () => {
  it("lists the usual speeds", () => {
    expect(defaultSpeedChoices("1.5")).toEqual(["0.25", "0.5", "0.75", "1.0", "1.25", "1.5", "1.75", "2.0", "2.5", "3.0", "4.0"]);
  });

  it("adds a saved speed that isn't one of them, in order", () => {
    expect(defaultSpeedChoices("1.35")).toEqual(
      ["0.25", "0.5", "0.75", "1.0", "1.25", "1.35", "1.5", "1.75", "2.0", "2.5", "3.0", "4.0"],
    );
  });
});

describe("the Shorts speed (#1082)", () => {
  const shorts = getSettingDefinition(SETTINGS.SHORTS_PLAYBACK_SPEED);

  it("starts as Same as videos and keeps any speed the player can pick", () => {
    expect(shorts.defaultValue).toBe(SAME_AS_VIDEOS);
    for (const value of [SAME_AS_VIDEOS, "1.35", "1.0", "4.0"]) {
      expect(validateSettingValue(shorts, value).usedFallback).toBe(false);
    }
    expect(validateSettingValue(shorts, "videos").usedFallback).toBe(true);
  });

  it("follows the video speed and Remember speed while it is Same as videos", () => {
    expect(shortsSpeedRule(SAME_AS_VIDEOS, "1.5", true)).toEqual({ startRate: 1.5, savesTo: "videos" });
    expect(shortsSpeedRule(SAME_AS_VIDEOS, "1.5", false)).toEqual({ startRate: 1.5, savesTo: null });
  });

  it("has its own start speed and always saves a pick once it has one", () => {
    expect(shortsSpeedRule("1.25", "1.5", false)).toEqual({ startRate: 1.25, savesTo: "shorts" });
    expect(shortsSpeedRule("1.25", "1.5", true)).toEqual({ startRate: 1.25, savesTo: "shorts" });
  });

  it("offers Same as videos first, then the speeds, with a saved one of its own", () => {
    expect(shortsSpeedChoices(SAME_AS_VIDEOS)).toEqual([SAME_AS_VIDEOS, ...defaultSpeedChoices("1.0")]);
    expect(shortsSpeedChoices("1.35")).toContain("1.35");
  });
});
