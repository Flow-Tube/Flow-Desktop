import { originalImageUrl } from "./imageProxy";
import { type FramePosition, frameSources, pickThumbnailTier, squareCropTier, thumbnailSources } from "./thumbnailTiers";

export type ThumbnailQuality = "standard" | "large";

const YOUTUBE_VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;
const YOUTUBE_THUMBNAIL_RE = /(?:https?:)?\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/(?:vi|vi_webp)\/([a-zA-Z0-9_-]{11})\/[^/?#]+/i;
const YOUTUBE_THUMBNAIL_HOST_RE = /(?:^|\.)ytimg\.com$|(?:^|\.)youtube\.com$/i;
const GOOGLE_IMAGE_HOST_RE = /(?:^|\.)googleusercontent\.com$|(?:^|\.)ggpht\.com$/i;
const GOOGLE_CDN_SIZE_RE = /[=/-](?:w|h|s)\d+(?:-[whs]\d+)*/i;
const GOOGLE_CDN_PARAM_START_RE = /=(?:w|h|s)\d+/i;

export function isYoutubeVideoId(id?: string | null): id is string {
  return Boolean(id && YOUTUBE_VIDEO_ID.test(id));
}

/** The video an i.ytimg thumbnail URL belongs to, if it is one. */
export function thumbnailVideoId(url?: string | null): string | undefined {
  return url?.trim().match(YOUTUBE_THUMBNAIL_RE)?.[1];
}

export function youtubeThumbnailUrl(
  videoId: string,
  quality: ThumbnailQuality = "standard",
): string {
  const file = quality === "large" ? "maxresdefault" : "hq720";
  return `https://i.ytimg.com/vi/${videoId}/${file}.jpg`;
}

export function upgradeThumbnailUrl(
  url: string,
  quality: ThumbnailQuality = "standard",
): string {
  let upgraded = url.trim();
  if (upgraded.startsWith("//")) {
    upgraded = `https:${upgraded}`;
  }

  const targetFile = quality === "large" ? "maxresdefault" : "hq720";

  upgraded = upgraded.replace(
    /\/(vi(?:_webp)?)\/([a-zA-Z0-9_-]{11})\/(default|mqdefault|sddefault|hqdefault|hq720|maxresdefault)(?:\.\w+)?/i,
    `/vi/$2/${targetFile}.jpg`,
  );

  upgraded = upgraded.replace(
    /=w(\d+)-h(\d+)/,
    quality === "large" ? "=w1280-h720" : "=w640-h360",
  );

  return upgraded;
}

/**
 * Exists for every video, unlike `hq720` and `maxresdefault`. It is 480×360 with
 * the 16:9 frame letterboxed inside, so `object-cover` crops it to 480×270.
 */
export function youtubeHqDefaultUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/**
 * Every source from the requested quality down to `hqdefault`, so a missing
 * `maxresdefault` lands on `hq720` before the much smaller `hqdefault`.
 */
export function buildThumbnailSources(
  videoId?: string | null,
  fallbackUrl?: string | null,
  quality: ThumbnailQuality = "standard",
): string[] {
  if (isYoutubeVideoId(videoId)) {
    return [
      ...new Set([
        youtubeThumbnailUrl(videoId, quality),
        youtubeThumbnailUrl(videoId, "standard"),
        youtubeHqDefaultUrl(videoId),
      ]),
    ];
  }

  if (!fallbackUrl?.trim()) return [];
  return [
    ...new Set([
      upgradeThumbnailUrl(fallbackUrl, quality),
      upgradeThumbnailUrl(fallbackUrl, "standard"),
    ]),
  ];
}

export interface ThumbnailOverride {
  /** DeArrow's image, tried ahead of YouTube's own files: they always load, so anything after them never shows. */
  url?: string | null;
  /** Fall back to YouTube's frames from the video instead of the uploader's thumbnail. */
  youTubeFrames?: boolean;
  /** Which of those frames, the middle one unless a place was picked. */
  framePosition?: FramePosition | null;
}

/**
 * The thumbnail files for a card drawn `cssWidth` CSS px wide, best first; an unknown width
 * leaves the choice to the screen. A non-YouTube image is the last resort.
 */
export function resolveYoutubeThumbnailCandidates(
  videoId?: string | null,
  fallbackUrl?: string | null,
  cssWidth?: number,
  override: ThumbnailOverride = {},
): string[] {
  const raw = fallbackUrl?.trim();
  const resolvedId = isYoutubeVideoId(videoId) ? videoId : thumbnailVideoId(raw);

  const first = override.url?.trim();
  const candidates = first ? [first] : [];
  if (resolvedId) {
    const tier = pickThumbnailTier(cssWidth);
    if (override.youTubeFrames) return [...new Set([...candidates, ...frameSources(resolvedId, tier, override.framePosition ?? undefined)])];
    candidates.push(...thumbnailSources(resolvedId, tier));
  }
  if (raw) {
    candidates.push(upgradeThumbnailUrl(raw, "standard"), raw);
  }
  return [...new Set(candidates.filter(Boolean))];
}

export function isUnavailableYoutubeThumbnail(img: HTMLImageElement): boolean {
  try {
    const url = new URL(originalImageUrl(img.currentSrc || img.src));
    if (!YOUTUBE_THUMBNAIL_HOST_RE.test(url.hostname)) return false;
  } catch {
    return false;
  }

  const width = img.naturalWidth;
  const height = img.naturalHeight;

  return width > 0 && height > 0 && width <= 160 && height <= 120;
}

function isGoogleImageUrl(url: string): boolean {
  try {
    return GOOGLE_IMAGE_HOST_RE.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function isYt3ImageUrl(url: string): boolean {
  try {
    return new URL(url).hostname.toLowerCase().startsWith("yt3.");
  } catch {
    return false;
  }
}

function withGoogleEqualsParam(url: string, param: string): string | null {
  const paramStart = url.search(GOOGLE_CDN_PARAM_START_RE);
  if (paramStart >= 0 && url[paramStart] === "=") {
    return `${url.slice(0, paramStart)}=${param}`;
  }
  return null;
}

/**
 * Square artwork `size` px on a side. A song whose art is its video's thumbnail is drawn from
 * mqdefault while that covers the square, and from hq720 above it.
 */
export function upgradeMusicImageUrl(url: string | null | undefined, size = 1080): string | undefined {
  if (!url?.trim()) return undefined;
  let upgraded = url.trim();
  if (upgraded.startsWith("//")) upgraded = `https:${upgraded}`;

  const videoId = thumbnailVideoId(upgraded);
  if (videoId) {
    const tier = squareCropTier(size);
    return tier.name === "hq720"
      ? upgradeThumbnailUrl(upgraded, "standard")
      : `https://i.ytimg.com/vi/${videoId}/${tier.name}.jpg`;
  }

  if (isGoogleImageUrl(upgraded)) {
    if (isYt3ImageUrl(upgraded)) {
      return withGoogleEqualsParam(upgraded, `s${Math.min(size, 512)}`)
        ?? (GOOGLE_CDN_SIZE_RE.test(upgraded) ? upgraded.replace(GOOGLE_CDN_SIZE_RE, (match) => {
          const prefix = match[0] === "=" || match[0] === "/" || match[0] === "-" ? match[0] : "=";
          return `${prefix}s${Math.min(size, 512)}`;
        }) : `${upgraded}=s${Math.min(size, 512)}`);
    }

    const equalsParamUrl = withGoogleEqualsParam(upgraded, `w${size}-h${size}-p-l90-rj`);
    if (equalsParamUrl) return equalsParamUrl;

    if (GOOGLE_CDN_SIZE_RE.test(upgraded)) {
      return upgraded.replace(GOOGLE_CDN_SIZE_RE, (match) => {
        const prefix = match[0] === "=" || match[0] === "/" || match[0] === "-" ? match[0] : "=";
        return `${prefix}w${size}-h${size}`;
      });
    }

    const paramStart = upgraded.search(GOOGLE_CDN_PARAM_START_RE);
    const base = paramStart >= 0 ? upgraded.slice(0, paramStart) : upgraded;
    return `${base}=w${size}-h${size}-p-l90-rj`;
  }

  return upgraded;
}

export function upgradeLargeGoogleImageUrl(url: string | null | undefined, size = 2048): string | undefined {
  if (!url?.trim()) return undefined;
  let upgraded = url.trim();
  if (upgraded.startsWith("//")) upgraded = `https:${upgraded}`;

  if (isGoogleImageUrl(upgraded)) {
    const equalsParamUrl = withGoogleEqualsParam(upgraded, `s${size}`);
    if (equalsParamUrl) return equalsParamUrl;

    if (GOOGLE_CDN_SIZE_RE.test(upgraded)) {
      return upgraded.replace(GOOGLE_CDN_SIZE_RE, (match) => {
        const prefix = match[0] === "=" || match[0] === "/" || match[0] === "-" ? match[0] : "=";
        return `${prefix}s${size}`;
      });
    }

    const paramStart = upgraded.search(GOOGLE_CDN_PARAM_START_RE);
    const base = paramStart >= 0 ? upgraded.slice(0, paramStart) : upgraded;
    return `${base}=s${size}`;
  }

  return upgraded;
}

export function upgradeChannelBannerUrl(url: string | null | undefined): string | undefined {
  if (!url?.trim()) return undefined;
  let upgraded = url.trim();
  if (upgraded.startsWith("//")) upgraded = `https:${upgraded}`;

  if (isGoogleImageUrl(upgraded)) {
    const equalsParamStart = upgraded.search(GOOGLE_CDN_PARAM_START_RE);
    if (equalsParamStart >= 0) {
      return `${upgraded.slice(0, equalsParamStart)}${upgraded.slice(equalsParamStart).replace(/=(?:w|h|s)\d+/, "=w2560")}`;
    }

    if (GOOGLE_CDN_SIZE_RE.test(upgraded)) {
      return upgraded.replace(GOOGLE_CDN_SIZE_RE, (match) => {
        const prefix = match[0] === "=" || match[0] === "/" || match[0] === "-" ? match[0] : "=";
        return `${prefix}w2560`;
      });
    }

    return `${upgraded}=w2560`;
  }

  return upgraded;
}

/** A post image whose longest side is `size` px, from the drawn size; 2048 when it is unknown. */
export function upgradeCommunityPostImageUrl(url: string | null | undefined, size = 2048): string | undefined {
  return upgradeLargeGoogleImageUrl(url, size);
}

const AVATAR_SIZES = [48, 88, 176, 256, 512];

/**
 * The size to ask for an avatar drawn `slotPx` CSS pixels wide: the smallest of a few fixed
 * sizes that covers it on this screen. A 36 px slot filled from a 512 px image decodes about
 * a megabyte to show a few thousand pixels, and a feed has hundreds of them. Fixed sizes keep
 * slots of similar width on one cached file.
 */
export function avatarSize(slotPx: number, pixelRatio = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1): number {
  const needed = slotPx * Math.min(3, Math.max(1, pixelRatio));
  return AVATAR_SIZES.find((size) => size >= needed) ?? 512;
}

export function upgradeAvatarUrl(url: string | null | undefined, size = 512): string | undefined {
  if (!url?.trim()) return undefined;
  let upgraded = url.trim();
  if (upgraded.startsWith("//")) upgraded = `https:${upgraded}`;

  if (isGoogleImageUrl(upgraded)) {
    const equalsParamUrl = withGoogleEqualsParam(upgraded, `s${size}`);
    if (equalsParamUrl) return equalsParamUrl;

    if (GOOGLE_CDN_SIZE_RE.test(upgraded)) {
      return upgraded.replace(GOOGLE_CDN_SIZE_RE, (match) => {
        const prefix = match[0] === "=" || match[0] === "/" || match[0] === "-" ? match[0] : "=";
        return `${prefix}s${size}`;
      });
    }

    const paramStart = upgraded.search(GOOGLE_CDN_PARAM_START_RE);
    const base = paramStart >= 0 ? upgraded.slice(0, paramStart) : upgraded;
    return `${base}=s${size}`;
  }

  return upgraded;
}
