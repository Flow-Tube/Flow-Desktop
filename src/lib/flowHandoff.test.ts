import { describe, expect, it } from "vitest";

import { handoffToOpen, linkStartSeconds, parseFlowUrl } from "./flowHandoff";
import { SETTINGS } from "./settings/schema";
import { useAppSettingsStore } from "../store/useAppSettingsStore";

const open = (link: string) => parseFlowUrl(`flow://open?url=${encodeURIComponent(link)}`);
const VIDEO = "dQw4w9WgXcQ";

describe("flow://open", () => {
  it("opens the video", () => {
    expect(parseFlowUrl("flow://now-playing")).toEqual({ action: "now-playing" });
    expect(open(`https://www.youtube.com/watch?v=${VIDEO}`)).toEqual({ action: "watch", v: VIDEO, list: undefined });
    expect(open(`https://youtu.be/${VIDEO}`)).toEqual({ action: "watch", v: VIDEO, list: undefined });
  });

  it("starts a video at the time its link names", () => {
    expect(open(`https://youtu.be/${VIDEO}?t=42`)).toEqual({ action: "watch", v: VIDEO, t: 42 });
    expect(open(`https://www.youtube.com/watch?v=${VIDEO}&t=1m30s&list=PLabcdefghij`)).toEqual({ action: "watch", v: VIDEO, t: 90, list: "PLabcdefghij" });
    expect(open(`https://www.youtube.com/embed/${VIDEO}?start=75`)).toEqual({ action: "watch", v: VIDEO, t: 75 });
  });

  it("plays a video in the playlist its link names", () => {
    expect(open(`https://www.youtube.com/watch?v=${VIDEO}&list=PLabcdefghij`)).toEqual({ action: "watch", v: VIDEO, list: "PLabcdefghij" });
  });

  it("plays a video alone from an account's own list", () => {
    for (const list of ["LL", "WL", "LM"]) {
      expect(open(`https://www.youtube.com/watch?v=${VIDEO}&list=${list}`)).toEqual({ action: "watch", v: VIDEO, list: undefined });
    }
  });

  it("plays a video in the Mix its link names", () => {
    for (const list of ["RDdQw4w9WgXcQ", "RDAMVMdQw4w9WgXcQ"]) {
      expect(open(`https://www.youtube.com/watch?v=${VIDEO}&list=${list}`)).toEqual({ action: "watch", v: VIDEO, list });
    }
  });

  it("keeps a community radio list, which isn't a mix", () => {
    expect(open(`https://www.youtube.com/watch?v=${VIDEO}&list=RDCLAK5uy_abcdef`)?.action).toBe("watch");
    expect(open(`https://www.youtube.com/watch?v=${VIDEO}&list=RDCLAK5uy_abcdef`)).toMatchObject({ list: "RDCLAK5uy_abcdef" });
  });

  it("sends a song to the music player, with its list", () => {
    expect(open(`https://music.youtube.com/watch?v=${VIDEO}&list=RDAMVMabc`)).toEqual({ action: "music", v: VIDEO, list: "RDAMVMabc" });
    expect(open(`https://music.youtube.com/watch?v=${VIDEO}&list=LM`)).toEqual({ action: "music", v: VIDEO, list: undefined });
  });

  it("opens a Short in the Shorts player", () => {
    expect(open(`https://www.youtube.com/shorts/${VIDEO}`)).toEqual({ action: "page", route: `/shorts/${VIDEO}` });
  });

  it("opens playlists, albums, channels and artists on their own pages", () => {
    expect(open("https://www.youtube.com/playlist?list=PLabcdefghij")).toEqual({ action: "page", route: "/playlist/PLabcdefghij" });
    expect(open("https://music.youtube.com/playlist?list=PLabcdefghij")).toEqual({ action: "page", route: "/music/playlist/PLabcdefghij" });
    expect(open("https://www.youtube.com/playlist?list=OLAK5uy_abcdef")).toEqual({ action: "page", route: "/music/playlist/OLAK5uy_abcdef" });
    expect(open("https://music.youtube.com/browse/MPREb_abcdef")).toEqual({ action: "page", route: "/music/album/MPREb_abcdef" });
    expect(open("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv")).toEqual({ action: "page", route: "/channel/UCabcdefghijklmnopqrstuv" });
    expect(open("https://music.youtube.com/channel/UCabcdefghijklmnopqrstuv")).toEqual({ action: "page", route: "/music/artist/UCabcdefghijklmnopqrstuv" });
  });

  it("opens music links on YouTube while Show Music is off", () => {
    useAppSettingsStore.setState({ values: { [SETTINGS.MUSIC_CONTENT_ENABLED]: "false" } });
    try {
      expect(open(`https://music.youtube.com/watch?v=${VIDEO}`)).toEqual({ action: "watch", v: VIDEO, list: undefined });
      expect(open("https://music.youtube.com/playlist?list=PLabcdefghij")).toEqual({ action: "page", route: "/playlist/PLabcdefghij" });
      expect(open("https://music.youtube.com/channel/UCabcdefghijklmnopqrstuv")).toEqual({ action: "page", route: "/channel/UCabcdefghijklmnopqrstuv" });
      expect(open("https://music.youtube.com/browse/MPREb_abcdef")).toBeNull();
      expect(handoffToOpen({ action: "music", v: VIDEO, list: "RDAMVMabc" })).toEqual({ action: "watch", v: VIDEO, list: "RDAMVMabc" });
      expect(handoffToOpen({ action: "music-download", v: VIDEO })).toEqual({ action: "download", v: VIDEO });
      expect(handoffToOpen({ action: "channel", url: "https://music.youtube.com/@flow", music: true })).toMatchObject({ music: false });
    } finally {
      useAppSettingsStore.setState({ values: {} });
    }
    expect(handoffToOpen({ action: "music", v: VIDEO })).toEqual({ action: "music", v: VIDEO });
  });

  it("has the backend resolve a handle", () => {
    expect(open("https://www.youtube.com/@flow")).toEqual({ action: "channel", url: "https://www.youtube.com/@flow", music: false });
  });

  it("opens the account's own lists locally", () => {
    expect(open("https://www.youtube.com/playlist?list=LL")).toEqual({ action: "page", route: "/liked" });
    expect(open("https://www.youtube.com/playlist?list=WL")).toEqual({ action: "page", route: "/watch-later" });
    expect(open("https://music.youtube.com/playlist?list=LM")).toEqual({ action: "page", route: "/liked" });
  });

  it("plays a Mix link from the video it grew from, and has no page for one that names none", () => {
    expect(open("https://www.youtube.com/playlist?list=RDdQw4w9WgXcQ")).toEqual({ action: "watch", v: VIDEO, list: "RDdQw4w9WgXcQ" });
    expect(open("https://music.youtube.com/playlist?list=RDdQw4w9WgXcQ")).toEqual({ action: "music", v: VIDEO, list: "RDdQw4w9WgXcQ" });
    expect(open("https://www.youtube.com/playlist?list=RDMMdQw4w9WgXcQ")).toBeNull();
    expect(open("https://www.youtube.com/playlist?list=RDCLAK5uy_abcdef")).toEqual({ action: "page", route: "/playlist/RDCLAK5uy_abcdef" });
  });

  it("reads the same links from nocookie, piped.video and yewtu.be", () => {
    expect(open(`https://www.youtube-nocookie.com/embed/${VIDEO}`)).toMatchObject({ action: "watch", v: VIDEO });
    expect(open(`https://piped.video/watch?v=${VIDEO}`)).toMatchObject({ action: "watch", v: VIDEO });
    expect(open(`https://yewtu.be/watch?v=${VIDEO}&list=PLabcdefghij`)).toMatchObject({ action: "watch", list: "PLabcdefghij" });
    expect(open(`https://yewtu.be/shorts/${VIDEO}`)).toEqual({ action: "page", route: `/shorts/${VIDEO}` });
  });

  it("never guesses a channel from a front-end's bare path", () => {
    expect(open("https://piped.video/trending")).toBeNull();
    expect(open("https://yewtu.be/somename")).toBeNull();
    expect(open("https://www.youtube.com/trending")).toBeNull();
  });

  it("refuses anything that isn't a web link to these hosts", () => {
    for (const link of [
      "",
      "javascript:alert(1)",
      "file:///etc/passwd",
      `www.youtube.com/watch?v=${VIDEO}`,
      `https://evil.example/watch?v=${VIDEO}`,
      `https://youtube.com.evil.example/watch?v=${VIDEO}`,
      `https://www.youtube.com@evil.example/watch?v=${VIDEO}`,
      `https://notyoutube.com/watch?v=${VIDEO}`,
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/%E0%A4%A",
      `https://www.youtube.com/watch?v=${VIDEO}&a=${"x".repeat(2100)}`,
    ]) {
      expect(open(link), link).toBeNull();
    }
    expect(parseFlowUrl("flow://open")).toBeNull();
    expect(parseFlowUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseFlowUrl("flow://settings?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseFlowUrl("not a url")).toBeNull();
  });
});

describe("the older verbs", () => {
  it("still read a video, a position and a list", () => {
    expect(parseFlowUrl(`flow://watch?v=${VIDEO}&t=42&list=PLabcdefghij`)).toEqual({ action: "watch", v: VIDEO, t: 42, list: "PLabcdefghij" });
    expect(parseFlowUrl(`flow:///watch?v=${VIDEO}`)).toMatchObject({ action: "watch", v: VIDEO });
    expect(parseFlowUrl(`flow://music?v=${VIDEO}`)).toEqual({ action: "music", v: VIDEO });
    expect(parseFlowUrl(`flow://download?v=${VIDEO}`)).toEqual({ action: "download", v: VIDEO });
    expect(parseFlowUrl(`flow://music-download?v=${VIDEO}`)).toEqual({ action: "music-download", v: VIDEO });
  });

  it("keep a Mix and skip an unreadable list on a watch link", () => {
    expect(parseFlowUrl(`flow://watch?v=${VIDEO}&list=RDdQw4w9WgXcQ`)).toMatchObject({ list: "RDdQw4w9WgXcQ" });
    expect(parseFlowUrl(`flow://watch?v=${VIDEO}&list=bad!list`)).toMatchObject({ list: undefined });
    expect(parseFlowUrl(`flow://watch?v=${VIDEO}&t=abc`)).toMatchObject({ t: undefined });
    expect(parseFlowUrl("flow://watch?v=bad")).toBeNull();
  });
});

describe("linkStartSeconds", () => {
  const at = (t: string) => linkStartSeconds(`https://www.youtube.com/watch?v=${VIDEO}&t=${t}`);

  it("reads every form YouTube writes", () => {
    expect(at("90")).toBe(90);
    expect(at("90s")).toBe(90);
    expect(at("1m30s")).toBe(90);
    expect(at("2m")).toBe(120);
    expect(at("1h2m3s")).toBe(3723);
    expect(at("1h")).toBe(3600);
  });

  it("ignores a start of zero and anything that isn't a time", () => {
    for (const t of ["0", "0s", "", "abc", "1x", "-5", "1.5", "s", "1m30s;", "12345678901"]) {
      expect(at(t), t).toBeUndefined();
    }
    expect(linkStartSeconds(`https://www.youtube.com/watch?v=${VIDEO}`)).toBeUndefined();
    expect(linkStartSeconds("not a link")).toBeUndefined();
  });
});
