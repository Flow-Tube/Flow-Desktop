import { describe, expect, it } from "vitest";
import { videoCategoryLabel } from "./videoCategoryLabel";

describe("videoCategoryLabel", () => {
  it("names known categories and leaves a new one as YouTube sent it", () => {
    expect(videoCategoryLabel("Howto & Style")).toBe("Howto & Style");
    expect(videoCategoryLabel("Gaming")).toBe("Gaming");
    expect(videoCategoryLabel("Something New")).toBe("Something New");
  });
});
