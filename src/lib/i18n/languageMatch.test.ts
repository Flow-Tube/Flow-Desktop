import { describe, expect, it } from "vitest";
import { matchLanguage, systemRegion } from "./languageMatch";

const APP = ["ar", "de", "pt", "pt-BR", "yue-Hant", "zh-CN", "zh-TW"];
const CONTENT = ["de", "fil", "iw", "no", "pt", "pt-BR", "zh-CN", "zh-HK", "zh-TW"];

describe("matchLanguage", () => {
  it("takes the first system language with a translation", () => {
    expect(matchLanguage(["xx-YY", "de-AT", "ar"], APP)).toBe("de");
  });

  it("stops at English, which needs no choice", () => {
    expect(matchLanguage(["en-GB", "de-DE"], APP)).toBeNull();
    expect(matchLanguage(["fi-FI"], APP)).toBeNull();
    expect(matchLanguage([], APP)).toBeNull();
  });

  it("tells Brazilian Portuguese and the Chinese scripts apart", () => {
    expect(matchLanguage(["pt-BR"], APP)).toBe("pt-BR");
    expect(matchLanguage(["pt-PT"], APP)).toBe("pt");
    expect(matchLanguage(["zh-Hans-CN"], APP)).toBe("zh-CN");
    expect(matchLanguage(["zh-Hant-TW"], APP)).toBe("zh-TW");
    expect(matchLanguage(["zh-HK"], CONTENT)).toBe("zh-HK");
    expect(matchLanguage(["zh-HK"], APP)).toBe("zh-TW");
  });

  it("reads the site's own spellings", () => {
    expect(matchLanguage(["he-IL"], CONTENT)).toBe("iw");
    expect(matchLanguage(["nb-NO"], CONTENT)).toBe("no");
    expect(matchLanguage(["tl"], CONTENT)).toBe("fil");
  });

  it("skips a tag it cannot read", () => {
    expect(matchLanguage(["not a tag", "de"], APP)).toBe("de");
  });
});

describe("systemRegion", () => {
  it("names the first region a system language carries", () => {
    expect(systemRegion(["de", "fr-CA", "en-US"])).toBe("CA");
    expect(systemRegion(["es-419"])).toBeNull();
    expect(systemRegion(["en"])).toBeNull();
  });
});
