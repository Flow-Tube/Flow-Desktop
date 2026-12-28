import type { ShortVideoSummary, VideoSummary } from "../types/video";

export interface SubscriptionFeedSections {
  showShorts: boolean;
  showLive: boolean;
  showVideos: boolean;
  excludedShortChannels: ReadonlySet<string>;
  /** Channels allowed to keep Shorts in Subscriptions even when Shorts are globally banned. */
  allowedShortChannels?: ReadonlySet<string>;
  finishedShorts: ReadonlySet<string>;
}

const isLiveVideo = (video: VideoSummary) => {
  const published = video.publishedText?.toLowerCase() ?? "";
  const views = video.viewCountText?.toLowerCase() ?? "";
  return Boolean(video.isLive) || published.includes("live") || views.includes("watching");
};

const asShort = (video: VideoSummary): ShortVideoSummary => ({
  type: "short",
  id: video.id,
  title: video.title,
  channelName: video.channelName,
  channelId: video.channelId ?? null,
  thumbnailUrl: video.thumbnailUrl ?? null,
  channelAvatarUrl: video.channelAvatarUrl ?? null,
  viewCountText: video.viewCountText ?? null,
  publishedText: video.publishedText ?? null,
});

/** On air now: a video that already has a length is a finished stream, whatever an older answer said. */
const isOnAir = (video: VideoSummary) => Boolean(video.isLive) && !((video.durationSeconds ?? 0) > 0);

/** Live streams first, then upcoming ones by how soon they start, then uploads in feed order (#2837). */
function streamsFirst(videos: VideoSummary[]): VideoSummary[] {
  const live = videos.filter(isOnAir);
  const upcoming = videos
    .filter((video) => !isOnAir(video) && video.isUpcoming)
    .sort((a, b) => (a.upcomingStartMs ?? Number.MAX_SAFE_INTEGER) - (b.upcomingStartMs ?? Number.MAX_SAFE_INTEGER));
  const rest = videos.filter((video) => !isOnAir(video) && !video.isUpcoming);
  return [...live, ...upcoming, ...rest];
}

/** The Subscriptions feed as its Shorts shelf and its grid, each holding only what will really show. */
export function splitSubscriptionFeed(
  videos: VideoSummary[],
  { showShorts, showLive, showVideos, excludedShortChannels, allowedShortChannels, finishedShorts }: SubscriptionFeedSections,
): { shortsForShelf: ShortVideoSummary[]; regularVideos: VideoSummary[] } {
  const shortsForShelf: ShortVideoSummary[] = [];
  const regularVideos: VideoSummary[] = [];
  for (const video of videos) {
    if (video.isShort) {
      const channelId = (video.channelId ?? "").replace("channel:", "");
      const permitted = showShorts
        ? !excludedShortChannels.has(channelId)
        : Boolean(channelId && allowedShortChannels?.has(channelId));
      if (permitted && !finishedShorts.has(video.id)) {
        shortsForShelf.push(asShort(video));
      }
    } else if (isLiveVideo(video) ? showLive : showVideos) {
      regularVideos.push(video);
    }
  }
  return { shortsForShelf, regularVideos: streamsFirst(regularVideos) };
}
