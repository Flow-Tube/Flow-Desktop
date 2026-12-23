import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(() => new Promise(() => {})),
  isTauri: () => false,
  convertFileSrc: (src: string) => src,
  Channel: class {
    onmessage = null;
  },
  Resource: class {},
  PluginListener: class {},
  transformCallback: () => 0,
  addPluginListener: vi.fn(),
}));

import { iosEntries, linkOfRow, searchIosSettings } from "./search";

describe("iOS settings search", () => {
  const entries = iosEntries();

  it("ranks Sync devices first when searching for sync", () => {
    const results = searchIosSettings("sync", entries);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.title).toBe("ios_page_sync");
    expect(linkOfRow("ios_page_sync")?.link).toEqual({ path: "/sync" });
  });

  it("finds Sync devices via related keywords like qr or pair", () => {
    expect(searchIosSettings("qr", entries).some((entry) => entry.title === "ios_page_sync")).toBe(true);
    expect(searchIosSettings("pair", entries).some((entry) => entry.title === "ios_page_sync")).toBe(true);
  });

  it("finds Settings navigation pages and routes like Diagnostics, Backup, and SponsorBlock", () => {
    expect(searchIosSettings("diagnostics", entries)[0]?.title).toBe("ios_page_diagnostics");
    expect(searchIosSettings("backup", entries)[0]?.title).toBe("ios_page_backup");
    expect(searchIosSettings("sponsorblock", entries).some((entry) => entry.title === "ios_page_sponsorblock")).toBe(true);
  });

  it("tolerates single-character typos on words of 4+ characters", () => {
    expect(searchIosSettings("sycn", entries).some((entry) => entry.title === "ios_page_sync")).toBe(true);
    expect(searchIosSettings("synk", entries).some((entry) => entry.title === "ios_page_sync")).toBe(true);
    expect(searchIosSettings("palyback", entries).some((entry) => entry.title === "ios_page_playback")).toBe(true);
  });
});
