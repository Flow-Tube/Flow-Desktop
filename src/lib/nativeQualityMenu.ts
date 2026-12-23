import type { StreamVariant } from "../types/video";
import { codecFamily, type VideoCodecFamily } from "./codecHealth";
import type { CodecSupport } from "./nativeCodecs";
import { heightOfQualitySetting } from "./nativeQuality";
import { variantHeight } from "./qualityTier";

/** How Flow for Android writes the codecs in its quality menu. */
export const CODEC_NAMES: Record<VideoCodecFamily, string> = { h264: "H264", vp9: "VP9", av1: "AV1" };

/** Above this many frames a second a quality names its rate, as YouTube does ("1080p50"). */
const PLAIN_FPS = 30;

export type CodecChoice = "Auto" | "H.264" | "VP9" | "AV1";

const FAMILIES: Record<Exclude<CodecChoice, "Auto">, VideoCodecFamily> = { "H.264": "h264", VP9: "vp9", AV1: "av1" };

export interface QualityPreferences {
  /** A quality setting such as "1080p", or "Auto". */
  quality: string;
  codec: string;
  fallbackCodec: string;
  limitTo30Fps: boolean;
}

const familyOf = (choice: string): VideoCodecFamily | null =>
  FAMILIES[choice as Exclude<CodecChoice, "Auto">] ?? null;

/**
 * The codecs in use, best first: the preferred one, the one to fall back to, then H.264, which every
 * video has. "Auto" as the preferred codec is H.264, the easiest on the battery; as the fallback it
 * takes VP9 under AV1, so a video without AV1 can still go above 1080p.
 */
export function enabledCodecs(codec: string, fallbackCodec: string, support: CodecSupport): VideoCodecFamily[] {
  const preferred = familyOf(codec) ?? "h264";
  const fallback = familyOf(fallbackCodec) ?? (preferred === "av1" ? "vp9" : "h264");
  return [...new Set<VideoCodecFamily>([preferred, fallback, "h264"])].filter((family) => support[family]);
}

const isHdr = (variant: StreamVariant) => /HDR/i.test(variant.qualityLabel);

/** "1080p", "1440p60" or "2160p60 HDR". */
export function qualityName(variant: StreamVariant): string {
  const fps = variant.fps && variant.fps > PLAIN_FPS ? variant.fps : "";
  return `${variantHeight(variant) ?? 0}p${fps}${isHdr(variant) ? " HDR" : ""}`;
}

/** The picked quality as the small player names it, without its codec; null for Auto. */
export function pickedQualityName(variants: readonly StreamVariant[], pickedId: string | null | undefined): string | null {
  const picked = variants.find((variant) => variant.id === pickedId);
  return picked ? qualityName(picked) : null;
}

/** The quality with its codec: "1440p50 VP9". */
export function codecQualityLabel(variant: StreamVariant): string {
  const family = codecFamily(variant.mimeType);
  return family ? `${qualityName(variant)} ${CODEC_NAMES[family]}` : qualityName(variant);
}

/**
 * The streams the player's menu offers, best resolution first: those with a codec in use, once for each
 * resolution and codec. SDR wins over HDR and the higher frame rate over the lower at the same height.
 */
export function playableVariants(variants: readonly StreamVariant[], enabled: readonly VideoCodecFamily[]): StreamVariant[] {
  const offered = variants
    .filter((variant) => {
      const family = codecFamily(variant.mimeType);
      return variant.isPlayable && variant.isVideoOnly && !!variant.localUrl && !!family && enabled.includes(family);
    })
    .sort(
      (a, b) =>
        (variantHeight(b) ?? 0) - (variantHeight(a) ?? 0) ||
        enabled.indexOf(codecFamily(a.mimeType)!) - enabled.indexOf(codecFamily(b.mimeType)!) ||
        Number(isHdr(a)) - Number(isHdr(b)) ||
        (b.fps ?? 0) - (a.fps ?? 0) ||
        (b.bitrate ?? 0) - (a.bitrate ?? 0),
    );
  const seen = new Set<string>();
  return offered.filter((variant) => {
    const key = `${variantHeight(variant)}:${codecFamily(variant.mimeType)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** What the native player opens a video with. */
export type StartPlan =
  /** The H.264 playlist the video came with, held to `maxHeight` (null for any). */
  | { kind: "default"; maxHeight: number | null; variant: StreamVariant | null }
  /** A playlist over just these streams: one picked quality, or a codec's whole ladder. */
  | { kind: "streams"; variants: StreamVariant[]; variant: StreamVariant | null };

/**
 * The quality and codec a video starts in. With H.264 preferred this stays with the default playlist,
 * so nothing about its playback changes. Resolution comes before codec: a 1440p setting takes VP9
 * where H.264 ends at 1080p, but only once VP9 is in use.
 */
export function startPlan(
  variants: readonly StreamVariant[],
  preferences: QualityPreferences,
  support: CodecSupport,
): StartPlan {
  const enabled = enabledCodecs(preferences.codec, preferences.fallbackCodec, support);
  const target = heightOfQualitySetting(preferences.quality);
  // Dropping the fast streams first keeps a slower one at the same height, which the menu hides.
  const slow = preferences.limitTo30Fps ? variants.filter((variant) => (variant.fps ?? 0) <= PLAIN_FPS) : [];
  const limited = playableVariants(slow, enabled);
  const pool = limited.length > 0 ? limited : playableVariants(variants, enabled);
  const heightOf = (variant: StreamVariant) => variantHeight(variant) ?? 0;

  if (target === null) {
    const family = enabled.find((codec) => pool.some((variant) => codecFamily(variant.mimeType) === codec));
    if (!family || (family === "h264" && limited.length === 0)) return { kind: "default", maxHeight: null, variant: null };
    return { kind: "streams", variants: pool.filter((variant) => codecFamily(variant.mimeType) === family), variant: null };
  }
  const variant = pool.find((candidate) => heightOf(candidate) <= target) ?? pool[pool.length - 1] ?? null;
  if (!variant || (codecFamily(variant.mimeType) === "h264" && limited.length === 0)) {
    return { kind: "default", maxHeight: target, variant };
  }
  return { kind: "streams", variants: [variant], variant };
}

/** About how many bytes the whole video takes in this quality, with its sound; null when unknown. */
export function estimatedBytes(variant: StreamVariant, audioBytes = 0): number | null {
  const picture = variant.contentLength ?? ((variant.bitrate ?? 0) / 8) * ((variant.approxDurationMs ?? 0) / 1000);
  return picture > 0 ? Math.round(picture + audioBytes) : null;
}

/** The menu's streams with one entry per resolution, for the grouped menu. */
export function groupByHeight(variants: readonly StreamVariant[]): Array<{ height: number; variants: StreamVariant[] }> {
  const groups = new Map<number, StreamVariant[]>();
  for (const variant of variants) {
    const height = variantHeight(variant) ?? 0;
    groups.set(height, [...(groups.get(height) ?? []), variant]);
  }
  return [...groups].map(([height, group]) => ({ height, variants: group }));
}

/** The stream AVPlayer shows at `height` (its picture's shorter side), for the "Auto (1080p50)" row. */
export function variantAtSize(variants: readonly StreamVariant[], width: number, height: number): StreamVariant | null {
  return (
    variants.find((variant) => variant.width === width && variant.height === height) ??
    variants.find((variant) => variantHeight(variant) === Math.min(width, height)) ??
    null
  );
}
