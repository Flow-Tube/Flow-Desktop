import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ShortItem } from "../../types/shorts";
import type { VideoDetails, VideoSummary } from "../../types/video";

const feedback = vi.hoisted(() => ({
  moreLikeThis: vi.fn(async () => undefined),
  markWatched: vi.fn(async () => undefined),
  notInterested: vi.fn(async () => undefined),
  blockChannel: vi.fn(async (_video: VideoSummary) => undefined),
}));
vi.mock("../video/useFeedbackToasts", () => ({ useFeedbackToasts: () => feedback }));

const { ShortActionBar } = await import("./ShortActionBar");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const short: ShortItem = { id: "short-1", title: "A Short", channelName: "Maker", channelId: null, thumbnailUrl: "" };
const details = { id: "short-1", title: "A Short", channelName: "Maker", channelId: "UCmaker" } as VideoDetails;

describe("ShortActionBar menu", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    feedback.blockChannel.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const render = (props: { details: VideoDetails | null }) =>
    act(() => {
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(ShortActionBar, {
            short,
            details: props.details,
            panelOpen: false,
            onRequestPanel: () => undefined,
            onMoreLikeThis: () => undefined,
            likeFromSurfaceRef: { current: () => undefined },
          }),
        ),
      );
    });
  const openMenu = () => act(() => host.querySelector<HTMLButtonElement>('button[aria-label="More options"]')!.click());
  const row = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

  it("offers Don't recommend once the Short's details name its channel", () => {
    render({ details });
    openMenu();
    act(() => row("Don't recommend this channel")!.click());
    expect(feedback.blockChannel).toHaveBeenCalledWith(expect.objectContaining({ channelId: "UCmaker" }));
  });

  it("leaves the row out while no channel is known", () => {
    render({ details: null });
    openMenu();
    expect(row("Not interested")).toBeTruthy();
    expect(row("Don't recommend this channel")).toBeUndefined();
  });
});
