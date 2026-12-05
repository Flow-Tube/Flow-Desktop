import { describe, expect, it } from "vitest";

import { AFTER_CREDITS_KEYWORD, DURING_CREDITS_KEYWORD, creditScenes, creditScenesFact } from "./creditScenes";

describe("creditScenes", () => {
  it("reads the two TMDB keywords", () => {
    expect(creditScenes([{ id: 4565 }])).toBeNull();
    expect(creditScenes([{ id: DURING_CREDITS_KEYWORD }])).toBe("during");
    expect(creditScenes([{ id: AFTER_CREDITS_KEYWORD }, { id: 1 }])).toBe("after");
    expect(creditScenes([{ id: AFTER_CREDITS_KEYWORD }, { id: DURING_CREDITS_KEYWORD }])).toBe("both");
  });

  it("says nothing without a keyword", () => {
    expect(creditScenesFact(null)).toBeNull();
    expect(creditScenesFact("after")).toBeTruthy();
  });
});
