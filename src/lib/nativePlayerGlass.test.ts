import { describe, expect, it, vi } from "vitest";

import { songMenu } from "../components/music/sheet/mobile/playerMenus";
import type { MusicMenuAction } from "../components/music/MusicCardMenu";
import { describeIslands, describeSheet, setPlayerIslands, type GlassMenuItem } from "./nativePlayerGlass";

const invoke = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const FRAME = { x: 20, y: 60, w: 44, h: 44 };

describe("describeIslands", () => {
  it("sends the place and look without the handlers, and finds each handler by id", () => {
    const onPress = vi.fn();
    const { islands, handlers } = describeIslands([
      { spec: { id: "like", items: [{ id: "like", label: "Like", symbol: "heart", onPress }] }, frame: FRAME },
    ]);

    expect(islands).toEqual([{ id: "like", ...FRAME, items: [{ id: "like", label: "Like", symbol: "heart" }] }]);
    handlers.get("like")?.(undefined);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("reaches actions inside submenus", () => {
    const start = vi.fn();
    const { handlers } = describeIslands([
      {
        spec: {
          id: "more",
          items: [
            {
              id: "more",
              label: "More",
              menu: [{ items: [{ id: "sleep", label: "Sleep", sections: [{ items: [{ id: "sleep-15", label: "15 min", onSelect: start }] }] }] }],
            },
          ],
        },
        frame: FRAME,
      },
    ]);

    handlers.get("sleep-15")?.(undefined);
    expect(start).toHaveBeenCalledOnce();
  });
});

describe("setPlayerIslands", () => {
  it("numbers each update, so UIKit can drop one that arrives late", async () => {
    await setPlayerIslands({ visible: false, animated: false, dark: true, islands: [] });
    await setPlayerIslands({ visible: true, animated: true, dark: true, islands: [] });

    const [hide, show] = (invoke.mock.calls as unknown as Array<[string, { spec: { order: number } }]>).map(([, args]) => args.spec.order);
    expect(show).toBeGreaterThan(hide!);
  });
});

describe("describeSheet", () => {
  it("passes a changed value to its row", () => {
    const onChange = vi.fn();
    const { spec, handlers } = describeSheet({
      title: "Lyrics",
      closeLabel: "Close",
      dark: true,
      height: 440,
      groups: [[{ id: "blur", type: "switch", label: "Blur", on: true, onChange }], [{ id: "hint", type: "note", label: "Hint" }]],
    });

    handlers.get("blur")?.(false);
    expect(onChange).toHaveBeenCalledWith(false);
    expect(handlers.has("hint")).toBe(false);
    expect(JSON.stringify(spec)).not.toContain("onChange");
  });
});

describe("songMenu", () => {
  const action = (id: string, group: MusicMenuAction["group"]): MusicMenuAction => ({ id, label: id, icon: null, group, onSelect: () => {} });
  const timer: GlassMenuItem = { id: "sleep-timer", label: "Sleep timer" };
  const ids = (actions: MusicMenuAction[]) => songMenu(actions, timer).map((section) => section.items.map((item) => item.id));

  it("groups the actions as tiles, places to go, extras and blocks, and drops none", () => {
    expect(
      ids([
        action("start-radio", "quick"),
        action("view-artist-1", "go"),
        action("view-artist-2", "go"),
        action("add-to-album", "library"),
        action("download", "quick"),
        action("share", "library"),
        action("details", "library"),
        action("block-artist", "feed"),
      ]),
    ).toEqual([
      ["song-download", "song-add-to-album", "song-share"],
      ["song-start-radio", "song-view-artist-1", "song-view-artist-2"],
      ["sleep-timer", "song-details"],
      ["song-block-artist"],
    ]);
  });

  it("keeps the sleep timer for a file that has no actions", () => {
    expect(ids([])).toEqual([["sleep-timer"]]);
  });
});
