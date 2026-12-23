import { describe, expect, it } from "vitest";

import type { StreamVariant } from "../types/video";
import {
  codecQualityLabel,
  enabledCodecs,
  estimatedBytes,
  groupByHeight,
  pickedQualityName,
  playableVariants,
  qualityName,
  startPlan,
  variantAtSize,
  type QualityPreferences,
} from "./nativeQualityMenu";

const MIME = {
  h264: 'video/mp4; codecs="avc1.64002a"',
  vp9: 'video/webm; codecs="vp9"',
  av1: 'video/mp4; codecs="av01.0.12M.08"',
};

function variant(codec: keyof typeof MIME, height: number, fps = 50, extra: Partial<StreamVariant> = {}): StreamVariant {
  return {
    id: `${codec}-${height}-${fps}`,
    localUrl: `http://127.0.0.1:1/stream/${codec}-${height}-${fps}`,
    qualityLabel: `${height}p${fps > 30 ? fps : ""}`,
    mimeType: MIME[codec],
    width: Math.round((height * 16) / 9),
    height,
    fps,
    bitrate: height * 1000,
    isDefault: false,
    isPlayable: true,
    hasAudio: false,
    isVideoOnly: true,
    deliveryMethod: "adaptive",
    ...extra,
  };
}

const VIDEO = [
  variant("h264", 1080),
  variant("h264", 720),
  variant("h264", 480, 25),
  variant("vp9", 2160),
  variant("vp9", 1440),
  variant("vp9", 1080),
  variant("vp9", 480, 25),
  variant("av1", 2160),
  variant("av1", 1080),
];

const IPHONE_13_MINI = { h264: true, vp9: true, av1: false };
const IPHONE_18_PRO = { h264: true, vp9: true, av1: true };
const OLD_IOS = { h264: true, vp9: false, av1: false };

const prefs = (over: Partial<QualityPreferences> = {}): QualityPreferences => ({
  quality: "1080p",
  codec: "H.264",
  fallbackCodec: "Auto",
  limitTo30Fps: false,
  ...over,
});

const labels = (codec: string, support: typeof IPHONE_13_MINI, fallback = "Auto") =>
  playableVariants(VIDEO, enabledCodecs(codec, fallback, support)).map(codecQualityLabel);

describe("the picked quality in the small player", () => {
  it("leaves the codec out", () => {
    expect(pickedQualityName(VIDEO, "vp9-2160-50")).toBe("2160p50");
    expect(pickedQualityName(VIDEO, "h264-480-25")).toBe("480p");
    expect(pickedQualityName(VIDEO, "auto")).toBeNull();
  });
});

describe("the quality menu", () => {
  it("offers only H.264 until another codec is switched on", () => {
    expect(labels("H.264", IPHONE_13_MINI)).toEqual(["1080p50 H264", "720p50 H264", "480p H264"]);
    expect(labels("Auto", IPHONE_18_PRO)).toEqual(["1080p50 H264", "720p50 H264", "480p H264"]);
  });

  it("lists VP9 beside H.264 once it is on, best resolution first", () => {
    expect(labels("VP9", IPHONE_13_MINI)).toEqual([
      "2160p50 VP9",
      "1440p50 VP9",
      "1080p50 VP9",
      "1080p50 H264",
      "720p50 H264",
      "480p VP9",
      "480p H264",
    ]);
  });

  it("never offers what the device can't decode", () => {
    expect(labels("AV1", IPHONE_13_MINI, "H.264")).toEqual(["1080p50 H264", "720p50 H264", "480p H264"]);
    expect(labels("VP9", OLD_IOS)).toEqual(["1080p50 H264", "720p50 H264", "480p H264"]);
    expect(labels("AV1", IPHONE_18_PRO, "H.264")).toContain("2160p50 AV1");
  });

  it("falls back from AV1 to VP9 on its own, or to the codec picked for that", () => {
    expect(enabledCodecs("AV1", "Auto", IPHONE_18_PRO)).toEqual(["av1", "vp9", "h264"]);
    expect(enabledCodecs("AV1", "H.264", IPHONE_18_PRO)).toEqual(["av1", "h264"]);
    expect(enabledCodecs("H.264", "VP9", IPHONE_13_MINI)).toEqual(["h264", "vp9"]);
  });

  it("shows one row for each resolution and codec: SDR, and the higher frame rate", () => {
    const rows = playableVariants(
      [
        variant("vp9", 2160, 60, { id: "hdr", qualityLabel: "2160p60 HDR" }),
        variant("vp9", 2160, 60, { id: "sdr" }),
        variant("vp9", 2160, 30, { id: "slow" }),
        variant("vp9", 1440, 60, { id: "gone", isPlayable: false }),
        variant("h264", 360, 25, { id: "muxed", isVideoOnly: false, hasAudio: true }),
      ],
      ["vp9", "h264"],
    );
    expect(rows.map((row) => row.id)).toEqual(["sdr"]);
  });

  it("names the frame rate only above 30, and HDR", () => {
    expect(qualityName(variant("vp9", 1440, 60))).toBe("1440p60");
    expect(qualityName(variant("h264", 720, 30))).toBe("720p");
    expect(qualityName(variant("vp9", 2160, 60, { qualityLabel: "2160p60 HDR" }))).toBe("2160p60 HDR");
  });

  it("groups the codecs of a resolution", () => {
    const groups = groupByHeight(playableVariants(VIDEO, ["vp9", "h264"]));
    expect(groups.map((group) => [group.height, group.variants.length])).toEqual([[2160, 1], [1440, 1], [1080, 2], [720, 1], [480, 2]]);
  });

  it("estimates a size from the length of the file, or from its bitrate", () => {
    expect(estimatedBytes(variant("h264", 1080, 50, { contentLength: 1000 }), 200)).toBe(1200);
    expect(estimatedBytes(variant("h264", 1080, 50, { bitrate: 8000, approxDurationMs: 10_000 }))).toBe(10_000);
    expect(estimatedBytes(variant("h264", 1080, 50, { bitrate: null }))).toBeNull();
  });

  it("finds the stream on screen by its picture", () => {
    expect(variantAtSize(VIDEO, 1280, 720)?.id).toBe("h264-720-50");
    expect(variantAtSize(VIDEO, 720, 1280)?.id).toBe("h264-720-50");
    expect(variantAtSize(VIDEO, 0, 0)).toBeNull();
  });
});

describe("where a video starts", () => {
  it("stays with the default playlist for H.264, held to the setting", () => {
    expect(startPlan(VIDEO, prefs(), IPHONE_13_MINI)).toMatchObject({ kind: "default", maxHeight: 1080, variant: { id: "h264-1080-50" } });
    expect(startPlan(VIDEO, prefs({ quality: "Auto" }), IPHONE_13_MINI)).toEqual({ kind: "default", maxHeight: null, variant: null });
  });

  it("takes H.264's best for a higher setting while no other codec is on", () => {
    expect(startPlan(VIDEO, prefs({ quality: "2160p" }), IPHONE_13_MINI)).toMatchObject({ kind: "default", variant: { id: "h264-1080-50" } });
  });

  it("plays the preferred codec at the setting", () => {
    expect(startPlan(VIDEO, prefs({ quality: "1440p", codec: "VP9" }), IPHONE_13_MINI)).toMatchObject({ kind: "streams", variant: { id: "vp9-1440-50" } });
  });

  it("goes over the whole ladder of the preferred codec on Auto", () => {
    const plan = startPlan(VIDEO, prefs({ quality: "Auto", codec: "AV1" }), IPHONE_18_PRO);
    expect(plan.kind === "streams" && plan.variants.map((item) => item.id)).toEqual(["av1-2160-50", "av1-1080-50"]);
  });

  it("holds back 50 and 60 fps when asked, unless there is nothing else", () => {
    expect(startPlan(VIDEO, prefs({ limitTo30Fps: true }), IPHONE_13_MINI)).toMatchObject({ kind: "streams", variant: { id: "h264-480-25" } });
    const fastOnly = [variant("h264", 1080, 60)];
    expect(startPlan(fastOnly, prefs({ limitTo30Fps: true }), IPHONE_13_MINI)).toMatchObject({ kind: "default" });
  });

  it("copes with a video without streams", () => {
    expect(startPlan([], prefs(), IPHONE_13_MINI)).toEqual({ kind: "default", maxHeight: 1080, variant: null });
  });
});
