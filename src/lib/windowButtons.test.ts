import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => "linux" }));

import { drawsOwnFrame, MAC_BUTTON_STRIP_HEIGHT, readWindowButtonsPlace, showsTitleBar, titleBarHeight } from "./windowButtons";

describe("showsTitleBar", () => {
  it("keeps today's title bar by default", () => {
    expect(readWindowButtonsPlace(undefined)).toBe("titlebar");
    expect(readWindowButtonsPlace("bogus")).toBe("titlebar");
    expect(showsTitleBar("titlebar", true, false)).toBe(true);
  });

  it("drops the bar where the top bar holds the buttons, and keeps it where there is no top bar", () => {
    expect(showsTitleBar("topbar", true, false)).toBe(false);
    expect(showsTitleBar("topbar", false, false)).toBe(true);
  });

  it("never shows a bar with no buttons, or on macOS", () => {
    expect(showsTitleBar("none", false, false)).toBe(false);
    expect(showsTitleBar("titlebar", true, true)).toBe(false);
  });

  it("gives the page no room for a bar that is hidden", () => {
    expect(titleBarHeight(false)).toBe(0);
    expect(titleBarHeight(true)).toBe(32);
  });

  it("hands the whole frame to the system with the system title bar", () => {
    expect(readWindowButtonsPlace("system", false)).toBe("system");
    expect(showsTitleBar("system", true, false)).toBe(false);
    expect(showsTitleBar("system", false, false)).toBe(false);
    expect(drawsOwnFrame("system")).toBe(false);
    expect(drawsOwnFrame("titlebar")).toBe(true);
    expect(drawsOwnFrame("none")).toBe(true);
  });

  it("keeps macOS on its own title bar when a backup brings the system choice", () => {
    expect(readWindowButtonsPlace("system", true)).toBe("titlebar");
  });

  it("offers macOS the title bar or the top bar, with a strip on screens without a top bar", () => {
    expect(readWindowButtonsPlace("topbar", true)).toBe("topbar");
    expect(readWindowButtonsPlace("none", true)).toBe("titlebar");
    expect(showsTitleBar("titlebar", false, true)).toBe(false);
    expect(showsTitleBar("topbar", true, true)).toBe(false);
    expect(showsTitleBar("topbar", false, true)).toBe(true);
    expect(titleBarHeight(true, true)).toBe(MAC_BUTTON_STRIP_HEIGHT);
    expect(titleBarHeight(false, true)).toBe(0);
  });
});
