import { describe, expect, it } from "vitest";

import { autoChoice, choicesByLanguage } from "./useExternalSubtitles";

const c = (id: string, lang: string) => ({ id, lang });

describe("OpenSubtitles choices", () => {
  it("groups up to three files a language, the viewer's first", () => {
    const groups = choicesByLanguage([c("1", "de"), c("2", "en"), c("3", "en"), c("4", "en"), c("5", "en"), c("6", "")], "en-US");
    expect(groups.map((g) => [g.lang, g.files.length])).toEqual([["en", 3], ["de", 1]]);
  });

  it("shows one only under foreign audio with nothing in the viewer's language", () => {
    const list = [c("1", "en"), c("2", "ko")];
    expect(autoChoice(list, "en", "ko", [], false)?.id).toBe("1");
    expect(autoChoice(list, "en", "en", [], false)).toBeNull();
    expect(autoChoice(list, "en", "ko", ["en"], false)).toBeNull();
    expect(autoChoice(list, "en", "ko", [], true)).toBeNull();
    expect(autoChoice(list, "fr", "ko", [], false)).toBeNull();
  });
});
