import { describe, expect, it } from "vitest";

import {
  estimateClipBytes,
  formatClipClock,
  parseClipTimestamp,
  validateClipRange,
} from "./downloadClip";

describe("downloadClip", () => {
  it("parses SS, MM:SS, and HH:MM:SS timestamps", () => {
    expect(parseClipTimestamp("45")).toBe(45);
    expect(parseClipTimestamp("1:20")).toBe(80);
    expect(parseClipTimestamp("01:02:05")).toBe(3725);
    expect(parseClipTimestamp("0:12.5")).toBe(12.5);
    expect(parseClipTimestamp("")).toBeNull();
    expect(parseClipTimestamp("1:60")).toBeNull();
    expect(parseClipTimestamp("-5")).toBeNull();
    expect(parseClipTimestamp("1:2:3:4")).toBeNull();
    expect(parseClipTimestamp("abc")).toBeNull();
  });

  it("formats clip clock strings", () => {
    expect(formatClipClock(0)).toBe("0:00");
    expect(formatClipClock(80)).toBe("1:20");
    expect(formatClipClock(3725)).toBe("1:02:05");
  });

  it("validates clip ranges against video duration", () => {
    expect(validateClipRange("0:10", "1:00", 120)).toEqual({
      ok: true,
      startSeconds: 10,
      endSeconds: 60,
    });
    expect(validateClipRange("bad", "1:00", 120)).toEqual({
      ok: false,
      errorKey: "download_clip_invalid_format",
    });
    expect(validateClipRange("1:00", "1:00", 120)).toEqual({
      ok: false,
      errorKey: "download_clip_end_after_start",
    });
    expect(validateClipRange("0:10", "3:00", 120)).toEqual({
      ok: false,
      errorKey: "download_clip_exceeds_duration",
    });
    expect(validateClipRange("1:40", "1:40.4", 100)).toEqual({
      ok: false,
      errorKey: "download_clip_exceeds_duration",
    });
    expect(validateClipRange("1:40.1", "1:40.5", 100)).toEqual({
      ok: false,
      errorKey: "download_clip_exceeds_duration",
    });
    expect(validateClipRange("1:30", "1:40.4", 100)).toEqual({
      ok: true,
      startSeconds: 90,
      endSeconds: 100,
    });
    expect(validateClipRange("0:10", "0:30", 0)).toEqual({
      ok: true,
      startSeconds: 10,
      endSeconds: 30,
    });
  });

  it("estimates clip size proportionally", () => {
    expect(estimateClipBytes(10_000_000, 30, 120)).toBe(2_500_000);
    expect(estimateClipBytes(null, 30, 120)).toBeNull();
  });
});
