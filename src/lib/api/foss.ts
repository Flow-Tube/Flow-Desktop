import { invokeBackend } from "./errors";
import { isTauriEnv } from "./env";

// --------------------------------------------------------------------------------
// SponsorBlock
// --------------------------------------------------------------------------------

export interface SponsorBlockSegment {
  category: string;
  segment: [number, number];
  UUID: string;
  /** "skip", "mute", "full" or "poi". */
  actionType?: string;
}

export async function getSponsorBlockSegments(
  videoId: string,
  serverUrl?: string,
): Promise<SponsorBlockSegment[]> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock SponsorBlock segments.");
    return [
      {
        category: "sponsor",
        segment: [10, 25],
        UUID: "mock-sponsor-uuid-1",
      },
    ];
  }
  return invokeBackend<SponsorBlockSegment[]>("get_sponsorblock_segments", {
    videoId,
    serverUrl,
  });
}

/** A part of a music video with no song playing, in seconds. A zero video length wasn't recorded. */
export interface NonMusicSegment {
  startSeconds: number;
  endSeconds: number;
  videoDurationSeconds: number;
}

/** Looked up by a hash prefix of the id, so the server can't tell which video is playing. */
export async function getNonMusicSegments(videoId: string, serverUrl?: string): Promise<NonMusicSegment[]> {
  if (!(await isTauriEnv())) return [];
  return invokeBackend<NonMusicSegment[]>("get_non_music_segments", { videoId, serverUrl });
}

export interface SubmitSponsorBlockSegmentParams {
  videoId: string;
  startTime: number;
  endTime: number;
  category: string;
  userId: string;
  serverUrl?: string;
}

export async function submitSponsorBlockSegment(
  params: SubmitSponsorBlockSegmentParams,
): Promise<void> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Skipping SponsorBlock submission.");
    return;
  }
  await invokeBackend<void>("submit_sponsorblock_segment", {
    videoId: params.videoId,
    startTime: params.startTime,
    endTime: params.endTime,
    category: params.category,
    userId: params.userId,
    serverUrl: params.serverUrl,
  });
}

// --------------------------------------------------------------------------------
// DeArrow
// --------------------------------------------------------------------------------

export interface DeArrowOverride {
  title: string | null;
  thumbnailUrl: string | null;
  /** Whether a thumbnail submission won, including "keep the original", which gets no frame. */
  hasThumbnailEntry: boolean;
  /** Where to take a frame from, 0 to 1 through the video, when no thumbnail submission won. */
  randomTime: number | null;
  /** DeArrow's own length for the video, unknown until one of its users has watched it. */
  videoDuration: number | null;
}

export interface DeArrowThumbnailOptions {
  /** The "Use a video frame" switch. */
  randomFrame: boolean;
  /** The card's own length, which places the frame when DeArrow doesn't know the video's yet. */
  cardDurationSeconds?: number | null;
  /** Live and upcoming videos have no frame to show yet. */
  liveOrUpcoming?: boolean;
}

export const DEARROW_THUMBNAIL_URL = "https://dearrow-thumb.ajay.app/api/v1/getThumbnail";

export function deArrowFrameUrl(videoId: string, timeSeconds: number): string {
  return `${DEARROW_THUMBNAIL_URL}?videoID=${encodeURIComponent(videoId)}&time=${timeSeconds}`;
}

export interface DeArrowThumbnail {
  url: string | null;
  /**
   * The card wants a frame from the video, not the uploader's thumbnail: while DeArrow's image
   * loads, when it fails, or when the frame can't be placed, YouTube's own frames stand in.
   */
  youTubeFrames: boolean;
}

/**
 * The thumbnail a card shows from DeArrow's answer, the way the DeArrow extension and Flow for
 * Android pick it: a submission, or else, with "Use a video frame" on, the frame at DeArrow's
 * random time, placed by DeArrow's length for the video or the card's own.
 */
export function deArrowThumbnail(
  videoId: string,
  override: DeArrowOverride | null,
  { randomFrame, cardDurationSeconds, liveOrUpcoming = false }: DeArrowThumbnailOptions,
): DeArrowThumbnail {
  if (!override) return { url: null, youTubeFrames: false };
  if (override.thumbnailUrl || override.hasThumbnailEntry) {
    return { url: override.thumbnailUrl, youTubeFrames: !!override.thumbnailUrl };
  }
  if (!randomFrame || liveOrUpcoming) return { url: null, youTubeFrames: false };
  const duration = [override.videoDuration, cardDurationSeconds].find((value) => value != null && value > 0);
  const url = duration && override.randomTime != null ? deArrowFrameUrl(videoId, override.randomTime * duration) : null;
  return { url, youTubeFrames: true };
}

export async function getDeArrowOverride(videoId: string): Promise<DeArrowOverride | null> {
  if (!(await isTauriEnv())) return null;
  return invokeBackend<DeArrowOverride | null>("get_dearrow_override", { videoId });
}

// --------------------------------------------------------------------------------
// Return YouTube Dislike (RYD)
// --------------------------------------------------------------------------------

export interface RydData {
  id: string;
  dateCreated: string;
  likes: number;
  dislikes: number;
  rating: number;
  viewCount: number;
  deleted: boolean;
}

const YOUTUBE_VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;

export async function getReturnYouTubeDislike(videoId: string): Promise<RydData | null> {
  if (!YOUTUBE_VIDEO_ID.test(videoId)) return null;
  if (!(await isTauriEnv())) return null;

  try {
    return await invokeBackend<RydData | null>("get_return_youtube_dislike", { videoId });
  } catch (error) {
    console.warn("Failed to fetch RYD data", error);
    return null;
  }
}
