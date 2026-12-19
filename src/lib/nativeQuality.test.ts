import { describe, expect, it } from "vitest";
import { chooseNativeQuality, heightOfQualitySetting, maxSizeForHeight, nativeQualityChoice } from "./nativeQuality";

describe("native player quality", () => {
  it("caps at a wide frame of the picked height, or not at all for Auto", () => {
    expect(maxSizeForHeight(1080)).toBe(1920);
    expect(maxSizeForHeight(720)).toBe(1280);
    expect(maxSizeForHeight(null)).toBe(0);
  });

  it("reads the height of the quality setting", () => {
    expect(heightOfQualitySetting("1080p")).toBe(1080);
    expect(heightOfQualitySetting("2160p60")).toBe(2160);
    expect(heightOfQualitySetting("Auto")).toBeNull();
    expect(heightOfQualitySetting(undefined)).toBeNull();
  });

  it("keeps a pick for its own video only", () => {
    chooseNativeQuality("abc", 480);
    expect(nativeQualityChoice("abc")).toBe(480);
    expect(nativeQualityChoice("other")).toBeUndefined();
    chooseNativeQuality("abc", null);
    expect(nativeQualityChoice("abc")).toBeNull();
  });
});
