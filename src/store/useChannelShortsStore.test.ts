import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ getSetting: vi.fn(), setSetting: vi.fn() }));
vi.mock("../lib/api/db", () => db);

import { useChannelShortsStore } from "./useChannelShortsStore";

describe("hidden channel Shorts", () => {
  beforeEach(() => {
    useChannelShortsStore.setState({ excluded: new Set(), allowed: new Set(), allowedEntries: [], loaded: false });
    db.getSetting.mockReset();
    db.setSetting.mockReset().mockResolvedValue(undefined);
  });

  it("reads what was saved", async () => {
    db.getSetting.mockImplementation((key: string) => {
      if (key === "subscription_shorts_excluded_channels") return Promise.resolve(JSON.stringify(["UC1"]));
      if (key === "shorts_allowed_channels") {
        return Promise.resolve(JSON.stringify([{ id: "UC2", name: "Creator Two" }]));
      }
      return Promise.resolve(null);
    });
    await useChannelShortsStore.getState().load();
    expect(useChannelShortsStore.getState().excluded.has("UC1")).toBe(true);
    expect(useChannelShortsStore.getState().allowed.has("UC2")).toBe(true);
    expect(useChannelShortsStore.getState().allowedEntries).toEqual([{ id: "UC2", name: "Creator Two", avatarUrl: undefined }]);
  });

  it("toggles per-channel Shorts allowlist and rolls back on write error", async () => {
    await useChannelShortsStore.getState().toggleAllowed("channel:UC9", { name: "Channel Nine" });
    expect(useChannelShortsStore.getState().allowed.has("UC9")).toBe(true);
    expect(db.setSetting).toHaveBeenLastCalledWith(
      "shorts_allowed_channels",
      JSON.stringify([{ id: "UC9", name: "Channel Nine" }]),
    );

    await useChannelShortsStore.getState().toggleAllowed("UC9");
    expect(useChannelShortsStore.getState().allowed.size).toBe(0);

    db.setSetting.mockRejectedValue(new Error("disk full"));
    await useChannelShortsStore.getState().toggleAllowed("UC9", { name: "Channel Nine" });
    expect(useChannelShortsStore.getState().allowed.size).toBe(0);
  });

  it("flips a channel and saves the list", async () => {
    await useChannelShortsStore.getState().toggle("UC1");
    expect(useChannelShortsStore.getState().excluded.has("UC1")).toBe(true);
    expect(db.setSetting).toHaveBeenLastCalledWith("subscription_shorts_excluded_channels", JSON.stringify(["UC1"]));
    await useChannelShortsStore.getState().toggle("UC1");
    expect(useChannelShortsStore.getState().excluded.size).toBe(0);
  });

  it("goes back when the save fails", async () => {
    db.setSetting.mockRejectedValue(new Error("disk full"));
    await useChannelShortsStore.getState().toggle("UC1");
    expect(useChannelShortsStore.getState().excluded.size).toBe(0);
  });
});
