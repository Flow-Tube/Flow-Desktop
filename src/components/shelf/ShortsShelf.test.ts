// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { ShortsShelf } from "./ShortsShelf";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { SETTINGS } from "../../lib/settings/schema";

vi.mock("../shorts/ShortCard", () => ({
  ShortCard: ({ short, queue }: { short: { id: string }; queue: unknown[] }) =>
    createElement("article", { "data-queue": queue.length }, short.id),
}));
const getWatchHistory = vi.hoisted(() => vi.fn());
vi.mock("../../lib/api/db", async (original) => ({ ...(await original<object>()), getWatchHistory }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ShortsShelf", () => {
  it("shows the Shorts it is given, finished or not", async () => {
    getWatchHistory.mockResolvedValue([
      { videoId: "done", watchDurationSeconds: 60, totalDurationSeconds: 60, isMusic: false },
    ]);
    useAppSettingsStore.setState((s) => ({ values: { ...s.values, [SETTINGS.HIDE_WATCHED_SHORTS]: "true" } }));
    const host = document.createElement("div");
    const root = createRoot(host);
    const shorts = [{ type: "short", id: "done", title: "done", channelName: "c" }] as never;
    await act(async () => root.render(createElement(ShortsShelf, { title: "Shorts", shorts, onPlay: () => {} })));
    expect(host.querySelectorAll("article")).toHaveLength(1);
    await act(async () => root.unmount());
  });

  it("renders the first cards of a long shelf, and still hands the player every Short", async () => {
    getWatchHistory.mockResolvedValue([]);
    const host = document.createElement("div");
    const root = createRoot(host);
    const shorts = Array.from({ length: 604 }, (_, index) => ({
      type: "short",
      id: `short-${index}`,
      title: `Short ${index}`,
      channelName: "c",
    })) as never;
    await act(async () => root.render(createElement(ShortsShelf, { title: "Shorts", shorts, onPlay: () => {} })));
    const cards = host.querySelectorAll("article");
    expect(cards).toHaveLength(24);
    expect(cards[0]!.getAttribute("data-queue")).toBe("604");
    await act(async () => root.unmount());
  });
});
