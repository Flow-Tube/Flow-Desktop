import { createElement } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CollapsibleComments } from "./CollapsibleComments";

const openMock = vi.fn();
vi.mock("./CommentsSection", () => ({
  default: ({ videoId, onClose }: { videoId: string; onClose?: () => void }) => {
    openMock(videoId);
    return createElement(
      "div",
      { "data-testid": "comments-body" },
      createElement("span", null, `Loaded for ${videoId}`),
      createElement("button", { type: "button", onClick: onClose }, "close-inner"),
    );
  },
}));

describe("CollapsibleComments", () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    openMock.mockReset();
    host = document.createElement("div");
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
  });

  it("starts collapsed without mounting CommentsSection, expands on tap, collapses back, and resets on video change", async () => {
    const root = createRoot(host);

    await act(async () => {
      root.render(createElement(CollapsibleComments, { videoId: "vid-1" }));
    });

    // Collapsed initially: CommentsSection must NOT mount or fetch.
    expect(openMock).not.toHaveBeenCalled();
    const toggleBtn = host.querySelector("button");
    expect(toggleBtn?.getAttribute("aria-expanded")).toBe("false");

    // Expand on click -> mounts CommentsSection lazily.
    await act(async () => {
      toggleBtn?.click();
      await Promise.resolve();
    });
    expect(openMock).toHaveBeenCalledWith("vid-1");
    expect(host.querySelector('[data-testid="comments-body"]')).not.toBeNull();

    // Collapse on header click -> unmounts CommentsSection.
    const collapseBtn = host.querySelector('button[aria-expanded="true"]') as HTMLButtonElement | null;
    expect(collapseBtn).not.toBeNull();
    await act(async () => {
      collapseBtn?.click();
    });
    expect(host.querySelector('[data-testid="comments-body"]')).toBeNull();

    // Expand again, then switch videoId -> must reset back to collapsed without loading new video's comments.
    await act(async () => {
      (host.querySelector('button[aria-expanded="false"]') as HTMLButtonElement)?.click();
      await Promise.resolve();
    });
    expect(host.querySelector('[data-testid="comments-body"]')).not.toBeNull();

    openMock.mockClear();
    await act(async () => {
      root.render(createElement(CollapsibleComments, { videoId: "vid-2" }));
    });
    expect(host.querySelector('[data-testid="comments-body"]')).toBeNull();
    expect(openMock).not.toHaveBeenCalled();

    await act(async () => root.unmount());
  });
});
