import type { WidgetVideoPick } from "./iosCarPlayBridge";
import { getWatchHistory, getWatchProgress } from "./api/db";
import { getHiddenContinueWatchingIds } from "./continueWatching";
import { getStoredPlaylistById, WATCH_LATER_PLAYLIST_ID } from "./playlistLibrary";
import { isYoutubeVideoId } from "./thumbnails";
import { buildContinueWatching } from "./useContinueWatching";
import { readSubscriptionFeed, refreshSubscriptionsAtStartup } from "./useSubscriptionFeed";
import { isKnownShort } from "./videoKind";
import { useSubscriptionStore } from "../store/useSubscriptionStore";
import type { VideoSummary } from "../types/video";

const HISTORY_SCAN = 50;
const QUEUE_SIZE = 50;
/** The Subscriptions page asks again after the same time. */
const PLAY_FRESH_MS = 15 * 60 * 1000;
/** The widget only shows one title, so it need not be as fresh as what plays. */
const SHOW_FRESH_MS = 60 * 60 * 1000;
const FINISHED_FRACTION = 0.9;

/** The smallest picture every video has without black bars above and below it. */
export function widgetThumbnailUrl(videoId: string, fallback?: string | null): string | null {
  return isYoutubeVideoId(videoId) ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : fallback ?? null;
}

/** A video one can listen to from start to end: no Short, no live or coming stream, no paywall. */
export function isListenable(video: VideoSummary): boolean {
  return (
    video.id.length > 0
    && !video.isShort
    && !isKnownShort(video.durationSeconds ?? 0)
    && !video.isLive
    && !video.isUpcoming
    && !video.isMembersOnly
  );
}

async function finishedVideoIds(): Promise<Set<string>> {
  const rows = await getWatchProgress();
  return new Set(rows.filter(([, watched, total]) => total > 0 && watched / total >= FINISHED_FRACTION).map(([id]) => id));
}

/**
 * The newest videos of the followed channels that were not finished yet, newest first. A feed older than
 * `maxAgeMs` is read again first; `Infinity` takes what is there.
 */
export async function loadSubscriptionVideos(maxAgeMs = PLAY_FRESH_MS): Promise<VideoSummary[]> {
  const store = useSubscriptionStore.getState();
  if (store.subscriptions.length === 0) await store.loadSubscriptions();
  const channels = useSubscriptionStore.getState().subscriptions;
  if (channels.length === 0) return [];
  // The feed is kept for all channels together, as the Subscriptions page reads it.
  const ids = channels.map((channel) => channel.id);
  let feed = await readSubscriptionFeed(ids);
  if (maxAgeMs !== Infinity && (!feed || Date.now() - feed.cachedAt > maxAgeMs)) {
    await refreshSubscriptionsAtStartup(ids);
    feed = (await readSubscriptionFeed(ids)) ?? feed;
  }
  const musicChannels = new Set(channels.filter((channel) => channel.isMusic).map((channel) => channel.id));
  const finished = await finishedVideoIds();
  const videos = (feed?.videos ?? []).filter(
    (video) => isListenable(video) && !finished.has(video.id) && !musicChannels.has(video.channelId ?? ""),
  );
  // Among new videos only a premiere has no length; the feed does not call it one. A feed whose lengths could
  // not be read at all says nothing, and what cannot be played is passed over then.
  const withLength = videos.filter((video) => video.durationSeconds);
  return (withLength.length > 0 ? withLength : videos).slice(0, QUEUE_SIZE);
}

export async function loadWatchLaterVideos(): Promise<VideoSummary[]> {
  const playlist = await getStoredPlaylistById(WATCH_LATER_PLAYLIST_ID);
  return (playlist?.tracks ?? []).filter(isListenable);
}

/** Videos started but not finished, newest first. */
export async function loadUnfinishedVideos(): Promise<VideoSummary[]> {
  return buildContinueWatching(await getWatchHistory(HISTORY_SCAN, 0), getHiddenContinueWatchingIds());
}

/** What the "Videos" widget offers: the video left last, and the newest one of the followed channels. */
export async function loadVideoPicks({ playingId, fetch }: { playingId: string | null; fetch: boolean }): Promise<WidgetVideoPick[]> {
  const [unfinished, latest] = await Promise.all([
    loadUnfinishedVideos(),
    loadSubscriptionVideos(fetch ? SHOW_FRESH_MS : Infinity),
  ]);
  const left = unfinished[0];
  const newest = latest.find((video) => video.id !== left?.id && video.id !== playingId);
  const pick = (role: WidgetVideoPick["role"], video: VideoSummary | undefined): WidgetVideoPick[] =>
    video
      ? [{
          role,
          videoId: video.id,
          title: video.title,
          channelName: video.channelName,
          progressFraction: role === "continue" ? (video.watchProgressPercent ?? 0) / 100 : 0,
          artworkFilename: null,
          artworkUrl: widgetThumbnailUrl(video.id, video.thumbnailUrl),
        }]
      : [];
  return [...pick("continue", left), ...pick("latest", newest)];
}
