import { describe, expect, it } from "vitest";

import type { TrackOption } from "./titleEngines";
import { pickSubtitle } from "./titleTracks";

const option = (id: string, lang: string, forced = false): TrackOption => ({ id, label: id, lang, forced });
const options = [option("s0", "eng"), option("s1", "forced-ita", true), option("s2", "ita"), option("x0", "ko")];

describe("pickSubtitle", () => {
  it("shows the viewer's language under foreign audio", () => {
    expect(pickSubtitle("ko", options, "en", null)).toBe("s0");
    expect(pickSubtitle("kor", [option("x0", "en", true)], "en", null)).toBe("x0");
  });

  it("shows only forced subtitles when the audio is the viewer's language", () => {
    expect(pickSubtitle("ita", options, "it", null)).toBe("s1");
    expect(pickSubtitle("en", options, "en", null)).toBeNull();
  });

  it("keeps the source's default when the audio language is unknown", () => {
    expect(pickSubtitle(null, options, "en", "x0")).toBe("x0");
    expect(pickSubtitle(null, options, "en", null)).toBeNull();
  });
});
