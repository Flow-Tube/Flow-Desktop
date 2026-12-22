import { describe, expect, it } from "vitest";

import strings from "./strings.json";

// The English text uses American spelling, so a search for one form finds every row (#1086).
const BRITISH = /\b(equalis\w*|colours?|favourites?|licence|greys|unrecognised|recognise)\b/i;

describe("English strings", () => {
  it("use American spelling", () => {
    const british = Object.entries(strings as Record<string, string>).filter(([, text]) => BRITISH.test(text));
    expect(british).toEqual([]);
  });
});
