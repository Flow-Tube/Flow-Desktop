import { beforeEach, describe, expect, it, vi } from "vitest";

const watchLater = { id: "watch-later", name: "Watch Later", sourceTitle: "Watch Later", description: "Videos saved to watch later", tracks: [], source: "Owned" as const };

/** Loads the library in French, which has a file of its own without the iOS port. */
async function inFrench() {
  vi.resetModules();
  window.localStorage.setItem("flow_app_language", "fr");
  const i18n = await import("./i18n/index");
  await i18n.initAppLanguage();
  return { ...i18n, ...(await import("./playlistLibrary")) };
}

describe("playlist texts in the app's language", () => {
  beforeEach(() => window.localStorage.clear());

  it("translates the count and the built-in playlist on a card", async () => {
    const { getPlural, getString, storedPlaylistToCardSummary } = await inFrench();
    const card = storedPlaylistToCardSummary({ ...watchLater, videoCountText: "12 videos" });
    expect(card.title).toBe(getString("watch_later"));
    expect(card.title).not.toBe("Watch Later");
    expect(card.videoCountText).toBe(getPlural("playlist_card_videos", 12));
    expect(card.description).toBeNull();
  });

  it("leaves names, descriptions and other counts as they are", async () => {
    const { storedPlaylistToCardSummary, videoCountLabel } = await inFrench();
    const card = storedPlaylistToCardSummary({ ...watchLater, id: "mine", name: "Mix", sourceTitle: null, description: "For the road" });
    expect(card).toMatchObject({ title: "Mix", description: "For the road" });
    expect(videoCountLabel("Playlist")).toBe("Playlist");
  });
});
