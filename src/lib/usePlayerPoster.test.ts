import { describe, expect, it } from "vitest";

import { firstUsablePoster, playerPosterCandidates, type PosterLoader } from "./usePlayerPoster";

const ID = "dQw4w9WgXcQ";
const CARD = `https://i.ytimg.com/vi/${ID}/hq720.jpg?sqp=-oaymwEcCNAFEJQDSFXyq4qpAw4IARUAAIhCGAFwAcABBg==`;

function image(url: string, width: number, height: number): HTMLImageElement {
  return { src: url, currentSrc: url, naturalWidth: width, naturalHeight: height } as HTMLImageElement;
}

/** Serves each URL at the size given, and fails the rest. */
function loader(sizes: Record<string, [number, number]>, asked: string[] = []): PosterLoader {
  return async (url) => {
    asked.push(url);
    const size = sizes[url];
    return size ? image(url, size[0], size[1]) : null;
  };
}

describe("playerPosterCandidates", () => {
  it("starts from YouTube's full-size file, not the card's resized copy", () => {
    const candidates = playerPosterCandidates(ID, CARD);
    expect(candidates[0]).toBe(`https://i.ytimg.com/vi_webp/${ID}/maxresdefault.webp`);
    expect(candidates[1]).toBe(`https://i.ytimg.com/vi/${ID}/maxresdefault.jpg`);
    expect(candidates).toContain(`https://i.ytimg.com/vi/${ID}/hq720.jpg`);
    expect(candidates[candidates.length - 2]).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`);
    expect(candidates[candidates.length - 1]).toBe(CARD);
  });

  it("puts DeArrow's image first", () => {
    const dearrow = "https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=x&time=12";
    expect(playerPosterCandidates(ID, CARD, dearrow)[0]).toBe(dearrow);
  });

  it("shows the frame picked for thumbnails, after DeArrow's image", () => {
    const candidates = playerPosterCandidates(ID, CARD, "https://dearrow/x", "end");
    expect(candidates.slice(0, 2)).toEqual(["https://dearrow/x", `https://i.ytimg.com/vi_webp/${ID}/maxres3.webp`]);
    expect(candidates.slice(0, -1).some((url) => /maxresdefault|hq720/.test(url))).toBe(false);
  });

  it("finds the video from the card's URL when the id isn't a YouTube one", () => {
    expect(playerPosterCandidates("", CARD)[0]).toBe(`https://i.ytimg.com/vi_webp/${ID}/maxresdefault.webp`);
  });

  it("keeps a local file's own poster alone", () => {
    expect(playerPosterCandidates("local_0123456789abcdef", "asset://cover.jpg")).toEqual(["asset://cover.jpg"]);
    expect(playerPosterCandidates("local_0123456789abcdef", null)).toEqual([]);
  });
});

describe("firstUsablePoster", () => {
  const candidates = playerPosterCandidates(ID, CARD);
  const maxresJpeg = `https://i.ytimg.com/vi/${ID}/maxresdefault.jpg`;
  const hq720Webp = `https://i.ytimg.com/vi_webp/${ID}/hq720.webp`;

  it("stops at the first file that loads", async () => {
    const asked: string[] = [];
    const url = await firstUsablePoster(candidates, loader({ [maxresJpeg]: [1280, 720] }, asked));
    expect(url).toBe(maxresJpeg);
    expect(asked).toHaveLength(2);
  });

  it("skips YouTube's grey placeholder for a size the video doesn't have", async () => {
    const url = await firstUsablePoster(
      candidates,
      loader({ [`https://i.ytimg.com/vi_webp/${ID}/maxresdefault.webp`]: [120, 90], [maxresJpeg]: [120, 90], [hq720Webp]: [1280, 720] }),
    );
    expect(url).toBe(hq720Webp);
  });

  it("shows the last candidate even when it is small", async () => {
    expect(await firstUsablePoster(candidates, loader({ [CARD]: [120, 90] }))).toBe(CARD);
  });

  it("gives up when every file fails or the video changes", async () => {
    expect(await firstUsablePoster(candidates, loader({}))).toBeNull();
    expect(await firstUsablePoster(candidates, loader({ [maxresJpeg]: [1280, 720] }), () => true)).toBeNull();
  });
});
