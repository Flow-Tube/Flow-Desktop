import { describe, expect, it } from "vitest";

import { SETTINGS_INDEX, type SettingEntry } from "./settingsIndex";
import { searchSettings } from "./settingsSearch";

const titles = (entries: SettingEntry[]) => entries.map((entry) => entry.title);

describe("searchSettings", () => {
  it("finds nothing for a blank query", () => {
    expect(searchSettings("  ", SETTINGS_INDEX)).toEqual([]);
  });

  it("needs every word to match", () => {
    expect(searchSettings("proxy zzzz", SETTINGS_INDEX)).toEqual([]);
  });

  it("ranks a title match first, and ignores case and accents", () => {
    expect(titles(searchSettings("PRÓXY", SETTINGS_INDEX))[0]).toBe("settings_enable_proxy");
  });

  it("finds a row by a keyword that isn't on it", () => {
    expect(titles(searchSettings("dubbed", SETTINGS_INDEX))).toContain("settings_audio_track_language");
  });

  it("finds rows by the page they're on", () => {
    expect(searchSettings("downloads", SETTINGS_INDEX).length).toBeGreaterThan(3);
  });

  it("finds the Extensions page's options (#825)", () => {
    expect(titles(searchSettings("dearrow", SETTINGS_INDEX))).toEqual(expect.arrayContaining([
      "extensions_de_arrow",
      "extensions_de_arrow_random_frame",
      "extensions_de_arrow_thumbnails_only",
    ]));
    expect(titles(searchSettings("clickbait", SETTINGS_INDEX))).toContain("extensions_de_arrow");
    expect(titles(searchSettings("dislikes", SETTINGS_INDEX))).toContain("extensions_return_dislike");
  });
});
