import { describe, expect, it } from "vitest";

import { frameSources, imageSizeStep, pickThumbnailTier, squareCropTier, THUMBNAIL_TIERS, thumbnailSources } from "./thumbnailTiers";

const ID = "dQw4w9WgXcQ";
const tier = (cssWidth: number | undefined, pixelRatio: number) => pickThumbnailTier(cssWidth, pixelRatio).name;

describe("pickThumbnailTier", () => {
  it("draws related and list rows from the small tiers", () => {
    expect(tier(160, 1)).toBe("mqdefault");
    expect(tier(192, 1)).toBe("mqdefault");
    expect(tier(160, 2)).toBe("mqdefault");
    expect(tier(192, 2)).toBe("hqdefault");
    expect(tier(192, 1.5)).toBe("mqdefault");
  });

  it("draws search rows at each breakpoint width", () => {
    expect(tier(360, 1)).toBe("hqdefault");
    expect(tier(288, 2)).toBe("sddefault");
    expect(tier(360, 2)).toBe("hq720");
  });

  it("follows a grid's column width", () => {
    // Six, four and two columns on a 1600 px window.
    expect(tier(250, 1)).toBe("mqdefault");
    expect(tier(380, 1)).toBe("hqdefault");
    expect(tier(780, 1)).toBe("hq720");
    expect(tier(250, 2)).toBe("hqdefault");
    expect(tier(320, 2)).toBe("sddefault");
    expect(tier(380, 2)).toBe("hq720");
    expect(tier(380, 1.5)).toBe("sddefault");
  });

  it("accepts a tier up to a tenth narrower than the card", () => {
    expect(tier(355, 1)).toBe("mqdefault");
    expect(tier(356, 1)).toBe("hqdefault");
  });

  it("keeps the screen's guess when the width is unknown", () => {
    expect(tier(undefined, 1)).toBe("hqdefault");
    expect(tier(0, 2)).toBe("hq720");
  });

  it("stops at hq720 for a card wider than it", () => {
    expect(tier(1600, 2)).toBe("hq720");
  });
});

describe("thumbnailSources", () => {
  it("tries each tier as WebP, then JPEG, ending on hqdefault", () => {
    expect(thumbnailSources(ID, pickThumbnailTier(360, 2))).toEqual([
      `https://i.ytimg.com/vi_webp/${ID}/hq720.webp`,
      `https://i.ytimg.com/vi/${ID}/hq720.jpg`,
      `https://i.ytimg.com/vi_webp/${ID}/hqdefault.webp`,
      `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`,
    ]);
    expect(thumbnailSources(ID, pickThumbnailTier(380, 1))).toEqual([
      `https://i.ytimg.com/vi_webp/${ID}/hqdefault.webp`,
      `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`,
    ]);
  });
});

describe("frameSources", () => {
  const names = (urls: string[]) => urls.filter((url) => url.endsWith(".jpg")).map((url) => url.split("/").pop());
  const [mq, , , hq720] = THUMBNAIL_TIERS;

  it("keeps to the middle frame unless a place is picked", () => {
    expect(names(frameSources("id", hq720))).toEqual(["maxres2.jpg", "sd2.jpg", "hq2.jpg", "hqdefault.jpg"]);
    expect(names(frameSources("id", mq))).toEqual(["mq2.jpg", "hq2.jpg", "hqdefault.jpg"]);
  });

  it("asks for the picked frame at every size", () => {
    expect(names(frameSources("id", hq720, "start"))).toEqual(["maxres1.jpg", "sd1.jpg", "hq1.jpg", "hqdefault.jpg"]);
    expect(names(frameSources("id", mq, "end"))).toEqual(["mq3.jpg", "hq3.jpg", "hqdefault.jpg"]);
  });
});

describe("squareCropTier", () => {
  it("uses mqdefault while its 180 px height covers the square, then hq720", () => {
    expect(squareCropTier(96).name).toBe("mqdefault");
    expect(squareCropTier(200).name).toBe("mqdefault");
    expect(squareCropTier(201).name).toBe("hq720");
    expect(squareCropTier(448).name).toBe("hq720");
  });
});

describe("imageSizeStep", () => {
  it("rounds the drawn size on this screen up to a shared step", () => {
    expect(imageSizeStep(48, 1)).toBe(128);
    expect(imageSizeStep(48, 2)).toBe(128);
    expect(imageSizeStep(224, 1)).toBe(256);
    expect(imageSizeStep(224, 2)).toBe(512);
    expect(imageSizeStep(680, 2)).toBe(1536);
  });

  it("stops at 2048", () => {
    expect(imageSizeStep(1600, 2)).toBe(2048);
  });
});
