import { useEffect, useMemo, useState } from "react";

import { proxiedImage } from "./imageProxy";
import { isUnavailableYoutubeThumbnail, isYoutubeVideoId, thumbnailVideoId } from "./thumbnails";
import { type FramePosition, posterFrameSources, posterSources } from "./thumbnailTiers";
import { useImageProxyStore } from "../store/useImageProxyStore";

/** Loads `url`, resolving with the image once it has decoded its size, or null when it fails. */
export type PosterLoader = (url: string) => Promise<HTMLImageElement | null>;

const RESOLVED_LIMIT = 200;
// Insertion order is age, so the first entry is the one to drop.
const resolved = new Map<string, string>();

function remember(key: string, url: string) {
  resolved.delete(key);
  resolved.set(key, url);
  if (resolved.size > RESOLVED_LIMIT) {
    const oldest = resolved.keys().next().value;
    if (oldest !== undefined) resolved.delete(oldest);
  }
}

/** Forgets every resolved poster, for tests. */
export function clearResolvedPosters() {
  resolved.clear();
}

/**
 * The files to try for the player's poster, best first: DeArrow's image when it has one, then
 * YouTube's full-size files, then the card's own URL. A video that isn't on YouTube keeps its own.
 * With a frame picked for thumbnails, that frame takes the place of YouTube's files.
 */
export function playerPosterCandidates(
  videoId: string | null | undefined,
  cardUrl: string | null | undefined,
  overrideUrl?: string | null,
  frame?: FramePosition | null,
): string[] {
  const card = cardUrl?.trim();
  const id = isYoutubeVideoId(videoId) ? videoId : thumbnailVideoId(card);
  const candidates = [overrideUrl?.trim(), ...(id ? (frame ? posterFrameSources(id, frame) : posterSources(id)) : []), card];
  return [...new Set(candidates.filter((url): url is string => Boolean(url)))];
}

/**
 * The first candidate that loads as a real picture. YouTube answers a missing size with a grey
 * 120×90 placeholder rather than an error, so a placeholder counts as missing unless it is last.
 */
export async function firstUsablePoster(
  candidates: readonly string[],
  load: PosterLoader,
  isCancelled: () => boolean = () => false,
): Promise<string | null> {
  for (const [index, url] of candidates.entries()) {
    if (isCancelled()) return null;
    const image = await load(url);
    if (!image) continue;
    if (index < candidates.length - 1 && isUnavailableYoutubeThumbnail(image)) continue;
    return url;
  }
  return null;
}

const loadImage: PosterLoader = (url) =>
  new Promise((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });

/**
 * The poster for the player: the card's image at once, since it is usually cached, then the
 * sharpest file YouTube has once it has loaded. The card's copy is sized for the card and looks
 * blurry once the player is in theater mode or full screen.
 */
export function usePlayerPoster(
  videoId: string | null | undefined,
  cardUrl: string | null | undefined,
  overrideUrl?: string | null,
  frame?: FramePosition | null,
): string | undefined {
  const proxyBase = useImageProxyStore((state) => state.base);
  const candidates = useMemo(
    () => playerPosterCandidates(videoId, cardUrl, overrideUrl, frame).map((url) => proxiedImage(url, proxyBase)),
    [cardUrl, frame, overrideUrl, proxyBase, videoId],
  );
  const key = candidates.join("\n");
  const [best, setBest] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    if (!key || resolved.has(key)) return;
    let cancelled = false;
    void firstUsablePoster(key.split("\n"), loadImage, () => cancelled).then((url) => {
      if (!url) return;
      remember(key, url);
      if (!cancelled) setBest({ key, url });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  // The uploader's image must not flash before a picked frame, so nothing stands in for that one.
  const fallback = overrideUrl?.trim() || (frame ? undefined : cardUrl?.trim());
  const shown = resolved.get(key) ?? (best?.key === key ? best.url : undefined);
  return shown ?? (fallback ? proxiedImage(fallback, proxyBase) : undefined);
}
