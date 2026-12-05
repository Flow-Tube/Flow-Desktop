import { describe, expect, it } from "vitest";

import { primaryLanguage, trackFor } from "./mediaLanguage";

describe("mediaLanguage", () => {
  it("compares two- and three-letter codes", () => {
    expect(primaryLanguage("kor")).toBe("ko");
    expect(primaryLanguage("en-US")).toBe("en");
    expect(primaryLanguage(undefined)).toBe("");
    expect(trackFor([{ lang: "eng" }, { lang: "kor" }], "ko")).toBe(1);
    expect(trackFor([{ lang: "eng" }], "ko")).toBe(-1);
    expect(trackFor([{ lang: "ko" }], null)).toBe(-1);
  });
});
