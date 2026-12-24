import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./api/db", () => ({
  getSetting: vi.fn(() => Promise.resolve(null)),
  setSetting: vi.fn(() => Promise.resolve()),
  getWatchHistory: vi.fn(() => Promise.resolve([])),
  getWatchProgress: vi.fn(() => Promise.resolve([])),
}));
vi.mock("./useSubscriptionFeed", () => ({
  readSubscriptionFeed: vi.fn(),
  refreshSubscriptionsAtStartup: vi.fn(() => Promise.resolve()),
}));

import { getWatchHistory, getWatchProgress } from "./api/db";
import { isListenable, loadSubscriptionVideos, loadVideoPicks } from "./iosListenSources";
import { readSubscriptionFeed, refreshSubscriptionsAtStartup } from "./useSubscriptionFeed";
import { useSubscriptionStore } from "../store/useSubscriptionStore";
import type { VideoSummary } from "../types/video";

const video = (id: string, extra: Partial<VideoSummary> = {}): VideoSummary => ({
  id, title: `Video ${id}`, channelName: "Talk", channelId: "UCtalk", durationSeconds: 900, ...extra,
});
const feed = (videos: VideoSummary[], ageMinutes = 0) => ({ videos, cachedAt: Date.now() - ageMinutes * 60_000 });

describe("iosListenSources", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getWatchHistory).mockResolvedValue([]);
    vi.mocked(getWatchProgress).mockResolvedValue([]);
    useSubscriptionStore.setState({
      subscriptions: [{ id: "UCtalk", name: "Talk" }, { id: "UCband", name: "Band", isMusic: true }],
    });
  });

  it("takes only videos one can listen to from start to end", () => {
    expect(isListenable(video("ok"))).toBe(true);
    expect(isListenable(video("unknown-length", { durationSeconds: null }))).toBe(true);
    for (const extra of [{ isShort: true }, { durationSeconds: 40 }, { isLive: true }, { isUpcoming: true }, { isMembersOnly: true }]) {
      expect(isListenable(video("no", extra))).toBe(false);
    }
  });

  it("leaves finished videos and music channels out of the subscriptions", async () => {
    vi.mocked(readSubscriptionFeed).mockResolvedValue(feed([video("premiere", { durationSeconds: null }), video("seen"), video("song", { channelId: "UCband" }), video("new")]));
    vi.mocked(getWatchProgress).mockResolvedValue([["seen", 890, 900]]);
    expect((await loadSubscriptionVideos()).map((v) => v.id)).toEqual(["new"]);
    expect(refreshSubscriptionsAtStartup).not.toHaveBeenCalled();
  });

  it("still plays a feed that has no lengths yet", async () => {
    vi.mocked(readSubscriptionFeed).mockResolvedValue(feed([video("a", { durationSeconds: null }), video("b", { durationSeconds: null })]));
    expect((await loadSubscriptionVideos()).map((v) => v.id)).toEqual(["a", "b"]);
  });

  it("asks again for an old feed, and keeps the old one when that fails", async () => {
    vi.mocked(readSubscriptionFeed).mockResolvedValueOnce(feed([video("old")], 120)).mockResolvedValueOnce(null);
    expect((await loadSubscriptionVideos()).map((v) => v.id)).toEqual(["old"]);
    expect(refreshSubscriptionsAtStartup).toHaveBeenCalledWith(["UCtalk", "UCband"]);
  });

  it("offers the unfinished video and a different new one", async () => {
    vi.mocked(getWatchHistory).mockResolvedValue([
      { videoId: "half", title: "Half", channelName: "Talk", watchDate: "2026-12-23T10:00:00Z", watchDurationSeconds: 450, totalDurationSeconds: 900 },
    ]);
    vi.mocked(readSubscriptionFeed).mockResolvedValue(feed([video("now"), video("half"), video("next")]));
    expect(await loadVideoPicks({ playingId: "now", fetch: true })).toMatchObject([
      { role: "continue", videoId: "half", progressFraction: 0.5 },
      { role: "latest", videoId: "next", progressFraction: 0 },
    ]);
  });
});
