import { describe, expect, it } from "vitest";

import { isStarved, lowerQuality, pickSabrAutoQuality, StallWatch, switchVideoQuality, videoBudgetKbps, WaitedSpeed } from "./sabrQuality";
import type { DashVideoTrack } from "./dashVideoTrack";
import type { StreamVariant } from "../types/video";

const H264 = 'video/mp4; codecs="avc1.640028"';
const VP9 = 'video/webm; codecs="vp9"';

const row = (id: string, height: number, kbps: number) => ({ id, height, width: (height * 16) / 9, bandwidth: kbps * 1000 });
const TRACKS: DashVideoTrack[] = [
  { id: "h264", codec: H264, mimeType: "video/mp4", bitrateList: [row("360", 360, 600), row("720", 720, 2000), row("1080", 1080, 4000)] },
  { id: "vp9", codec: VP9, mimeType: "video/webm", bitrateList: [row("v1080", 1080, 2500), row("v2160", 2160, 12000)] },
];
const BOX_1080 = { width: 1920, height: 1080 };

const auto = (extra: Partial<Parameters<typeof pickSabrAutoQuality>[0]>) =>
  pickSabrAutoQuality({ tracks: TRACKS, preferredCodec: "H.264", box: BOX_1080, budgetKbps: videoBudgetKbps(null), ...extra })?.id;

const variant = (id: string, height: number, mimeType: string, bitrate: number): StreamVariant =>
  ({ id, height, mimeType, bitrate, qualityLabel: `${height}p`, isPlayable: true }) as StreamVariant;

describe("pickSabrAutoQuality", () => {
  it("fills the player and no more when the speed is unknown", () => {
    expect(auto({})).toBe("1080");
    expect(auto({ box: { width: 1280, height: 720 } })).toBe("720");
  });

  it("leaves room in the measured speed for audio and headroom", () => {
    expect(videoBudgetKbps(5000)).toBe(3500);
    expect(auto({ budgetKbps: videoBudgetKbps(5000) })).toBe("720");
    expect(auto({ budgetKbps: 100 })).toBe("360");
  });

  it("keeps a larger quality that plays when the player shrinks, unless it is too fast", () => {
    const small = { width: 640, height: 360 };
    expect(auto({ box: small, currentId: "1080" })).toBe("1080");
    expect(auto({ box: small, currentId: "1080", budgetKbps: 2000 })).toBe("360");
  });

  it("has nothing to pick without a video track", () => {
    expect(auto({ tracks: [] })).toBeUndefined();
  });
});

describe("lowerQuality", () => {
  const qualities = [
    variant("1080", 1080, H264, 4_000_000),
    variant("v720", 720, VP9, 1_500_000),
    variant("720", 720, H264, 2_000_000),
    variant("360", 360, H264, 600_000),
  ];

  it("goes one down in the same codec", () => {
    expect(lowerQuality(qualities, "1080", Infinity)?.id).toBe("720");
    expect(lowerQuality(qualities, "720", Infinity)?.id).toBe("360");
  });

  it("goes straight to what the measured speed carries", () => {
    expect(lowerQuality(qualities, "1080", 700)?.id).toBe("360");
    expect(lowerQuality(qualities, "1080", 10)?.id).toBe("360");
  });

  it("changes codec only when its own has nothing lower", () => {
    expect(lowerQuality(qualities, "v720", Infinity)?.id).toBe("360");
  });

  it("stops at the bottom", () => {
    expect(lowerQuality(qualities, "360", Infinity)).toBeNull();
    expect(lowerQuality(qualities, "unknown", Infinity)).toBeNull();
  });
});

describe("WaitedSpeed", () => {
  it("goes by the segments that were waited for, the last three", () => {
    const speed = new WaitedSpeed();
    speed.note({ elapsedMs: 20, kbps: 400_000 });
    expect(speed.kbps).toBeNull();
    for (const kbps of [5000, 700, 900, 800]) speed.note({ elapsedMs: 4000, kbps });
    expect(speed.kbps).toBe(900);
  });
});

describe("isStarved", () => {
  it("counts a seek whose picture has not arrived, which WebKit calls ready", () => {
    expect(isStarved({ seeking: true, readyState: 4 })).toBe(true);
    expect(isStarved({ seeking: false, readyState: 2 })).toBe(true);
    expect(isStarved({ seeking: false, readyState: 4 })).toBe(false);
  });
});

describe("StallWatch", () => {
  it("waits three seconds into a stall once the load has settled", () => {
    const watch = new StallWatch(0);
    expect(watch.check("playing", 9_000)).toBe(false);
    expect(watch.check("stalled", 10_000)).toBe(false);
    expect(watch.check("stalled", 12_500)).toBe(false);
    expect(watch.check("stalled", 13_000)).toBe(true);
    expect(watch.check("stalled", 14_000)).toBe(false);
  });

  it("gives the first picture twenty seconds", () => {
    const watch = new StallWatch(0);
    watch.check("stalled", 0);
    expect(watch.check("stalled", 19_500)).toBe(false);
    expect(watch.check("stalled", 20_000)).toBe(true);
  });

  it("gives a seek eight seconds", () => {
    const watch = new StallWatch(0);
    watch.check("playing", 60_000);
    watch.seeked(60_000);
    watch.check("stalled", 60_500);
    expect(watch.check("stalled", 68_000)).toBe(false);
    expect(watch.check("stalled", 68_500)).toBe(true);
  });

  it("forgets a stall the viewer paused", () => {
    const watch = new StallWatch(0);
    watch.check("playing", 60_000);
    watch.check("stalled", 60_500);
    watch.check("idle", 63_000);
    expect(watch.check("stalled", 70_000)).toBe(false);
  });
});

describe("switchVideoQuality", () => {
  const run = (seeking: boolean, readyState: number) => {
    const calls: string[] = [];
    let time = 200;
    const video = document.createElement("video");
    Object.defineProperties(video, {
      seeking: { value: seeking },
      readyState: { value: readyState },
      currentTime: { get: () => time, set: (to: number) => calls.push(`seek ${(time = to)}`) },
    });
    const emit = (event: "seeking" | "seeked", at: number) => {
      time = at;
      video.dispatchEvent(new Event(event));
    };
    switchVideoQuality({ setRepresentationForTypeById: (type, id) => calls.push(`${type} ${id}`) }, video, "160");
    return { calls, emit };
  };

  it("repeats the seek once the quality is set, so the running download is dropped", () => {
    expect(run(true, 4).calls).toEqual(["video 160", "seek 200"]);
    expect(run(false, 2).calls).toEqual(["video 160", "seek 200"]);
  });

  it("leaves a player that has something to play alone", () => {
    expect(run(false, 4).calls).toEqual(["video 160"]);
  });

  it("seeks again when the seek ends somewhere else", () => {
    const { calls, emit } = run(true, 4);
    emit("seeking", 200);
    emit("seeked", 207.2);
    emit("seeked", 200);
    expect(calls).toEqual(["video 160", "seek 200", "seek 200"]);
  });

  it("leaves a seek that arrived, or another seek, alone", () => {
    const arrived = run(true, 4);
    arrived.emit("seeked", 200);
    arrived.emit("seeked", 900);
    expect(arrived.calls).toHaveLength(2);
    const replaced = run(true, 4);
    replaced.emit("seeking", 500);
    replaced.emit("seeked", 500);
    expect(replaced.calls).toHaveLength(2);
  });
});
