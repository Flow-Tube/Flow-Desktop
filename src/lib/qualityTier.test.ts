import { describe, expect, it } from "vitest";
import { qualityTier, variantHeight } from "./qualityTier";

describe("qualityTier", () => {
  it("names resolutions the way YouTube's quality menu does, with 8K on top", () => {
    expect(qualityTier(4320)).toBe("8K");
    expect(qualityTier(2160)).toBe("4K");
    expect(qualityTier(1440)).toBe("HD");
    expect(qualityTier(1080)).toBe("HD");
  });

  it("leaves 720p and below, and an unknown size, unnamed", () => {
    expect(qualityTier(720)).toBeNull();
    expect(qualityTier(144)).toBeNull();
    expect(qualityTier(null)).toBeNull();
    expect(qualityTier(undefined)).toBeNull();
  });
});

describe("variantHeight", () => {
  it("reads the resolution out of YouTube's label", () => {
    expect(variantHeight({ qualityLabel: "1440p60 HDR", width: 2560, height: 1440 })).toBe(1440);
    expect(variantHeight({ qualityLabel: "2160p" })).toBe(2160);
  });

  it("takes a portrait stream's shorter side when the label has no resolution", () => {
    expect(variantHeight({ qualityLabel: "", width: 1080, height: 1920 })).toBe(1080);
    expect(variantHeight({ qualityLabel: null, height: 720 })).toBe(720);
    expect(variantHeight({ qualityLabel: "tiny" })).toBeNull();
  });
});
