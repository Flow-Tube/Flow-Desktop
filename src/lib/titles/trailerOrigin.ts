import type { VideoSummary } from "../../types/video";
import { isLocalMediaId } from "../localMediaId";

/** The queue item for a title's trailer: a YouTube video that the YouTube side never learns from. */
export function trailerQueueItem(key: string, name: string): VideoSummary {
  return { id: key, title: name, channelName: "", origin: "titleTrailer" };
}

export function isTitleTrailer(video: Pick<VideoSummary, "origin"> | null | undefined): boolean {
  return video?.origin === "titleTrailer";
}

/**
 * Whether playing this video may write YouTube watch history, Recap views and FlowNeuro signals.
 * Library files keep their own record, and trailers opened from Movies & TV keep none.
 */
export function teachesYoutube(video: Pick<VideoSummary, "id" | "origin"> | null | undefined): boolean {
  return Boolean(video) && !isLocalMediaId(video!.id) && !isTitleTrailer(video);
}
