// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";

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

describe("useTrackBlockActions", () => {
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
});
