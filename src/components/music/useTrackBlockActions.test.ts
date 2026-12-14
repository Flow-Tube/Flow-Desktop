// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useMusicActionsStore } from "../../store/useMusicActionsStore";
import { useUiStore } from "../../store/useUiStore";
import type { SongItem } from "../../types/music";
import type { MusicMenuAction } from "./MusicCardMenu";
import { useTrackBlockActions } from "./useTrackBlockActions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function track(artists: { name: string; id: string | null }[]): SongItem {
  return {
    id: "song-1",
    title: "Test Track",
    artists,
    album: null,
    duration: 180,
    musicVideoType: null,
    thumbnail: "https://example.com/thumb.jpg",
    explicit: false,
    videoId: "song-1",
    playlistId: null,
    params: null,
  };
}

function actionsFor(song: SongItem | null): MusicMenuAction[] {
  let actions: MusicMenuAction[] = [];
  function Probe() {
    actions = useTrackBlockActions(song);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe)));
  act(() => root.unmount());
  return actions;
}

const notInterested = vi.fn();
const blockArtist = vi.fn();

describe("useTrackBlockActions", () => {
  beforeEach(() => {
    notInterested.mockReset().mockResolvedValue(undefined);
    blockArtist.mockReset().mockResolvedValue(undefined);
    useMusicActionsStore.setState({ notInterested, blockArtist });
    useUiStore.setState({ toast: null });
  });

  it("offers Don't recommend without the artist's name", () => {
    const actions = actionsFor(track([{ name: "A Very Long Artist Name Indeed", id: "UCartist" }]));
    expect(actions.map((action) => action.label)).toEqual(["Not interested", "Don't recommend this artist"]);
  });

  it("leaves Don't recommend out when the track has no artist", () => {
    expect(actionsFor(track([])).map((action) => action.id)).toEqual(["not-interested"]);
  });

  it("has nothing for no track", () => {
    expect(actionsFor(null)).toEqual([]);
  });

  it("names the blocked artist in the toast as written", async () => {
    const [, block] = actionsFor(track([{ name: "Cash $& Co", id: "UCcash" }]));
    await block!.onSelect();
    expect(blockArtist).toHaveBeenCalledWith({ id: "UCcash", name: "Cash $& Co" });
    expect(useUiStore.getState().toast).toMatchObject({ variant: "success", message: "Won't recommend Cash $& Co anymore" });
  });

  it("reports a failure instead of confirming it", async () => {
    notInterested.mockRejectedValue(new Error("db"));
    const [hide] = actionsFor(track([{ name: "Artist", id: null }]));
    await hide!.onSelect();
    expect(useUiStore.getState().toast).toMatchObject({ variant: "error", message: "Couldn't save that. Try again." });
  });
});
