import { describe, expect, it } from "vitest";
import { isDownloadDockHidden, type DownloadDockVisibilityInput } from "./iosDownloadVisibility";

const BASE: DownloadDockVisibilityInput = {
  adaptive: true,
  dialogOpen: false,
  musicFullOpen: false,
  videoFullscreen: false,
  pathname: "/",
  watchSheetOpen: false,
  drawerOpen: false,
  searchActive: false,
  modalOpen: false,
  hasToast: false,
};

describe("isDownloadDockHidden", () => {
  it("shows the dock on normal adaptive pages when no overlay is open", () => {
    expect(isDownloadDockHidden(BASE)).toBe(false);
    expect(isDownloadDockHidden({ ...BASE, pathname: "/music" })).toBe(false);
    expect(isDownloadDockHidden({ ...BASE, pathname: "/watch/abc123" })).toBe(false);
  });

  it("hides the dock on desktop only when a download dialog is open", () => {
    expect(isDownloadDockHidden({ ...BASE, adaptive: false, musicFullOpen: true, hasToast: true })).toBe(false);
    expect(isDownloadDockHidden({ ...BASE, adaptive: false, dialogOpen: true })).toBe(true);
  });

  it("hides the dock on adaptive layouts when immersive players or overlays are visible", () => {
    expect(isDownloadDockHidden({ ...BASE, musicFullOpen: true })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, videoFullscreen: true })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, watchSheetOpen: true })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, drawerOpen: true })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, searchActive: true })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, modalOpen: true })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, hasToast: true })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, pathname: "/shorts" })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, pathname: "/shorts/xyz" })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, pathname: "/downloads" })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, pathname: "/settings" })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, pathname: "/feed" })).toBe(true);
    expect(isDownloadDockHidden({ ...BASE, pathname: "/sponsorblock" })).toBe(true);
  });
});
