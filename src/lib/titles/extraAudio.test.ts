import { describe, expect, it } from "vitest";

import type { OpenedStream } from "../api/mediaExt";
import { extraTrackIndex, startingExtraTrack, withExtraAudio } from "./extraAudio";

const gupload: OpenedStream = {
  token: "t",
  url: "http://127.0.0.1/mext/t?url=x",
  kind: "hls",
  label: "Gupload",
  height: 1080,
  audioLangs: ["de"],
  subtitles: [],
  audioTracks: [{ url: "http://127.0.0.1/mext/t?url=eng", lang: "en" }],
};
const none = { audio: [], audioId: null, subtitles: [], subtitleId: null };

describe("extra audio tracks", () => {
  it("starts on a track in the wanted language when the video's audio isn't in it", () => {
    expect(startingExtraTrack(gupload, "en-US")).toBe(0);
    expect(startingExtraTrack(gupload, "de")).toBeNull();
    expect(startingExtraTrack(gupload, "fr")).toBeNull();
    expect(startingExtraTrack({ ...gupload, audioLangs: ["en"] }, "en")).toBeNull();
  });

  it("lists the video's own audio first and the extra tracks after it", () => {
    const menu = withExtraAudio(none, gupload, 0);
    expect(menu.audio.map((option) => option.id)).toEqual(["own", "extra:0"]);
    expect(menu.audio[0]!.lang).toBe("de");
    expect(menu.audioId).toBe("extra:0");
    expect(withExtraAudio(none, gupload, null).audioId).toBe("own");
    expect(withExtraAudio(none, { ...gupload, audioTracks: [] }, null)).toBe(none);
  });

  it("reads track ids back", () => {
    expect(extraTrackIndex("extra:2")).toBe(2);
    expect(extraTrackIndex("own")).toBeNull();
    expect(extraTrackIndex("extra:x")).toBeNull();
  });
});
