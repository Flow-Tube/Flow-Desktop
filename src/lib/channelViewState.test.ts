import { describe, expect, it } from "vitest";
import {
  CHANNEL_ABOUT_STATE,
  CHANNEL_HOME,
  aboutInState,
  channelVideosState,
  channelViewInState,
  sameChannelView,
  withChannelView,
  withoutAbout,
  type KeptChannelView,
} from "./channelViewState";

const videos: KeptChannelView = { view: { kind: "videos", request: { key: "p:EgZ2", params: "EgZ2" } }, search: "" };

describe("channelViewState", () => {
  it("brings back the tab kept with the entry, beside its other state", () => {
    const state = withChannelView({ railReturn: true }, videos);
    expect(state.railReturn).toBe(true);
    expect(channelViewInState(state)).toEqual(videos);
  });

  it("opens on Home with no search when nothing usable was kept", () => {
    expect(channelViewInState(null)).toEqual({ view: CHANNEL_HOME, search: "" });
    expect(channelViewInState({ channelView: { view: { kind: 3 } } })).toEqual({ view: CHANNEL_HOME, search: "" });
    expect(channelViewInState({ channelView: { view: { kind: "videos", request: { params: "x" } } } }).view).toBe(CHANNEL_HOME);
  });

  it("opens on the Videos tab when asked to", () => {
    expect(channelViewInState(channelVideosState("EgZ2"))).toEqual(videos);
  });

  it("opens About once and keeps the rest of the entry", () => {
    expect(aboutInState(CHANNEL_ABOUT_STATE)).toBe(true);
    expect(aboutInState(null)).toBe(false);
    const used = withoutAbout({ ...CHANNEL_ABOUT_STATE, railReturn: true });
    expect(used).toEqual({ railReturn: true });
    expect(aboutInState(used)).toBe(false);
  });

  it("compares by tab, request and search", () => {
    expect(sameChannelView(videos, { ...videos, view: { ...videos.view } })).toBe(true);
    expect(sameChannelView(videos, { ...videos, search: "live" })).toBe(false);
    expect(sameChannelView(videos, { view: CHANNEL_HOME, search: "" })).toBe(false);
  });
});
