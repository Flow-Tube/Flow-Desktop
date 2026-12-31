import { describe, expect, it, vi } from "vitest";

import { cardMenuSections } from "./cardMenu";
import type { MediaMenuAction } from "./MediaMenu";

const action = (id: string, group: MediaMenuAction["group"], extra: Partial<MediaMenuAction> = {}): MediaMenuAction => ({
  id,
  label: id,
  icon: null,
  group,
  onSelect: () => {},
  ...extra,
});

const VIDEO = [
  action("play-next", "library"),
  action("queue", "quick"),
  action("watch-later", "quick", { tileLabel: "Save" }),
  action("playlist", "quick"),
  action("download", "quick"),
  action("share", "library"),
  action("channel", "go"),
  action("mark-watched", "feed"),
  action("not-interested", "feed", { danger: true }),
  action("block-channel", "feed", { danger: true }),
];
const ids = (sections: ReturnType<typeof cardMenuSections>) => sections.map((section) => section.items.map((item) => item.id));

describe("cardMenuSections", () => {
  it("keeps three tiles and queues beside Play next", () => {
    const sections = cardMenuSections(VIDEO);

    expect(sections[0]).toMatchObject({ tiles: true });
    expect(sections[0]?.items.map((item) => item.label)).toEqual(["Save", "playlist", "download"]);
    expect(ids(sections)[1]).toEqual(["card-play-next", "card-queue", "card-share"]);
  });

  it("draws a symbol for listening and for playing incognito", () => {
    const items = cardMenuSections([action("listen", "quick"), action("play-incognito", "library")]).flatMap((section) => section.items);

    expect(items.map((item) => item.symbol)).toEqual(["headphones", "eyeglasses"]);
  });

  it("offers every action exactly once", () => {
    const flat = cardMenuSections([...VIDEO, action("report-ai", "feed")]).flatMap((section) =>
      section.items.flatMap((item) => item.sections?.flatMap((inner) => inner.items) ?? [item]),
    );

    expect(flat.map((item) => item.id).sort()).toEqual([...VIDEO.map(({ id }) => `card-${id}`), "card-report-ai"].sort());
  });

  it("puts a song's artists into one submenu", () => {
    const song = [action("view-artist-1", "go"), action("view-artist-2", "go"), action("view-album", "go")];

    expect(ids(cardMenuSections(song))).toEqual([["card-view-artist", "card-view-album"]]);
    expect(ids(cardMenuSections([song[0]!, song[2]!]))).toEqual([["card-view-artist-1", "card-view-album"]]);
  });

  it("only makes a submenu for more than one seldom used action", () => {
    expect(ids(cardMenuSections(VIDEO)).flat()).toContain("card-mark-watched");
    expect(ids(cardMenuSections([...VIDEO, action("report-ai", "feed")])).flat()).toContain("card-more");
  });

  it("shows red for blocking a channel but not for a plain hint", () => {
    const rows = cardMenuSections(VIDEO).flatMap((section) => section.items);

    expect(rows.find((row) => row.id === "card-not-interested")?.danger).toBe(false);
    expect(rows.find((row) => row.id === "card-block-channel")?.danger).toBe(true);
  });

  it("runs the action that was picked", () => {
    const onSelect = vi.fn();
    cardMenuSections([action("share", "library", { onSelect })])[0]?.items[0]?.onSelect?.();

    expect(onSelect).toHaveBeenCalledOnce();
  });
});
