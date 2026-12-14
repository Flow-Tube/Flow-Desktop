// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/api/db", () => ({
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => undefined),
  addWatchRecord: vi.fn(async () => undefined),
}));

import { useFeedActionsStore } from "../../store/useFeedActionsStore";
import { useUiStore } from "../../store/useUiStore";
import type { VideoSummary } from "../../types/video";
import { useFeedbackToasts, type FeedbackToasts } from "./useFeedbackToasts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const video: VideoSummary = { id: "v1", title: "A video", channelName: "Cash $& Co", channelId: "channel:UC1" };

const actions = {
  moreLikeThis: vi.fn(),
  markWatched: vi.fn(),
  markUnwatched: vi.fn(),
  notInterested: vi.fn(),
  blockChannel: vi.fn(),
  unblockChannel: vi.fn(),
};

function feedback(): FeedbackToasts {
  let result: FeedbackToasts | null = null;
  function Probe() {
    result = useFeedbackToasts();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(createElement(Probe)));
  act(() => root.unmount());
  return result!;
}

const toast = () => useUiStore.getState().toast;

describe("useFeedbackToasts", () => {
  beforeEach(() => {
    for (const action of Object.values(actions)) action.mockReset().mockResolvedValue(undefined);
    useFeedActionsStore.setState(actions);
    useUiStore.setState({ toast: null });
  });

  it("confirms More like this and Not interested without an Undo", async () => {
    const { moreLikeThis, notInterested } = feedback();
    await moreLikeThis(video);
    expect(toast()).toMatchObject({ variant: "success", message: "We'll show more like this", actions: [] });
    await notInterested(video);
    expect(toast()).toMatchObject({ variant: "success", message: "We'll show fewer like this", actions: [] });
    expect(actions.notInterested).toHaveBeenCalledWith(video);
  });

  it("names the channel it blocked and unblocks it from Undo", async () => {
    await feedback().blockChannel(video);
    expect(toast()).toMatchObject({ variant: "success", message: "Won't recommend Cash $& Co anymore" });
    act(() => toast()!.actions[0]!.onSelect!());
    expect(actions.unblockChannel).toHaveBeenCalledWith("UC1");
  });

  it("says this channel when the card has no channel name", async () => {
    await feedback().blockChannel({ ...video, channelName: " " });
    expect(toast()?.message).toBe("We won't recommend this channel");
  });

  it("marks the video unwatched from Undo", async () => {
    await feedback().markWatched(video);
    expect(toast()).toMatchObject({ variant: "success", message: "Marked as watched" });
    expect(toast()!.actions.map((action) => action.label)).toEqual(["Undo"]);
    act(() => toast()!.actions[0]!.onSelect!());
    expect(actions.markUnwatched).toHaveBeenCalledWith("v1");
  });

  it("shows an error, and no success, when saving fails", async () => {
    actions.markWatched.mockRejectedValue(new Error("db"));
    await feedback().markWatched(video);
    expect(toast()).toMatchObject({ variant: "error", message: "Couldn't save that. Try again." });
  });

  it("shows an error when Undo fails", async () => {
    actions.unblockChannel.mockRejectedValue(new Error("db"));
    await feedback().blockChannel(video);
    await act(async () => toast()!.actions[0]!.onSelect!());
    expect(toast()).toMatchObject({ variant: "error", message: "Couldn't save that. Try again." });
  });
});
