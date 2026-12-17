import type {
  EndScreen,
  SearchSuggestion,
  SearchVideosRequest,
  SearchVideosResponse,
  StoryboardLevel,
  VideoDetails,
  VideoMetadata,
  StreamInfo,
  ChannelAbout,
  ChannelDetails,
  ChannelPage,
  ChannelTabResponse,
  ChannelItem,
  PlaylistDetailsResponse,
  Comment,
  CommentsResponse,
  LiveChatResponse,
  VideoSummary,
  RelatedPage,
  ExploreDestinationId,
  ExploreGrid,
  ExplorePage,
  ExploreTarget,
  PostSummary,
} from "../../types/video";
import { isTauriEnv } from "./env";
import {
  BackendApiError,
  getBackendErrorMessage,
  invokeBackend,
} from "./errors";

export { BackendApiError as YoutubeApiError };

export function getYoutubeErrorMessage(error: unknown): string {
  return getBackendErrorMessage(error);
}

export async function searchVideos(
  request: SearchVideosRequest,
): Promise<SearchVideosResponse> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning curated mock video results.");
    return {
      items: [
        {
          id: "dQw4w9WgXcQ",
          title: "Building an Offline Recommendation Engine with Rust & SQLite",
          channelName: "Fireship",
          thumbnailUrl: "https://images.unsplash.com/photo-1607799279861-4dd421887fb3?q=80&w=300",
          durationSeconds: 156,
          publishedText: "3 days ago",
          viewCountText: "235K views",
        },
        {
          id: "3s7h2tqD9oI",
          title: "Astrophysics Masterclass: Understanding the Quantum Field",
          channelName: "Veritasium",
          thumbnailUrl: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=300",
          durationSeconds: 980,
          publishedText: "1 week ago",
          viewCountText: "1.2M views",
        },
        {
          id: "9T8y3H1xQ4s",
          title: "Cosmic Lo-Fi Session: Music to Code/Relax/Study",
          channelName: "Lofi Girl",
          thumbnailUrl: "https://images.unsplash.com/photo-1518495973542-4542c06a5843?q=80&w=300",
          durationSeconds: 18000,
          publishedText: "Live Now",
          viewCountText: "45K watching",
        },
        {
          id: "6H7J8K9L0M",
          title: "Why Memory Safety in Rust Actually Matters",
          channelName: "The Primeagen",
          thumbnailUrl: "https://images.unsplash.com/photo-1629654297299-c8506221ca97?q=80&w=300",
          durationSeconds: 720,
          publishedText: "2 days ago",
          viewCountText: "98K views",
        },
      ],
      nextPageToken: "mock-token",
      source: "mock-extractor",
    };
  }
  return invokeBackend<SearchVideosResponse>("search_videos", { request });
}

export async function getOriginalTitle(videoId: string): Promise<string | null> {
  if (!(await isTauriEnv())) return null;
  return invokeBackend<string | null>("get_original_title", { videoId });
}

export async function getVideoDetails(videoId: string): Promise<VideoDetails> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock video details.");
    return {
      id: videoId,
      title: "Building an Offline Recommendation Engine with Rust & SQLite",
      channelName: "Fireship",
      description: "A deep dive into local telemetry recommendation matrices.",
      thumbnailUrl: "https://images.unsplash.com/photo-1607799279861-4dd421887fb3?q=80&w=300",
      durationSeconds: 156,
    };
  }
  return invokeBackend<VideoDetails>("get_video_details", { videoId });
}

export async function getRelatedVideos(videoId: string): Promise<RelatedPage> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock related content.");
    return {
      items: [
        {
          id: "dQw4w9WgXcQ",
          itemType: "video",
          title: "Mock Related Video",
          channelName: "Mock Creator",
          thumbnailUrl: "https://images.unsplash.com/photo-1607799279861-4dd421887fb3?q=80&w=300",
          durationSeconds: 180,
          publishedText: "3 months ago",
          viewCountText: "2M views",
          videoId: "dQw4w9WgXcQ",
          playlistId: null,
          isMix: false,
        },
      ],
      continuation: null,
    };
  }
  return invokeBackend<RelatedPage>("get_related_videos", { videoId });
}

export async function getMoreRelatedVideos(continuation: string): Promise<RelatedPage> {
  if (!(await isTauriEnv())) return { items: [], continuation: null };
  return invokeBackend<RelatedPage>("get_more_related_videos", { continuation });
}

/** A listed video's length, views, upload date and category, from one small request. */
export async function getVideoMetadata(videoId: string): Promise<VideoMetadata> {
  if (!(await isTauriEnv())) throw new Error("Video metadata requires the desktop app.");
  return invokeBackend<VideoMetadata>("get_video_metadata", { videoId });
}

/** The video's category, from a small request of its own. */
export interface PaidPromotionLabel {
  text: string | null;
  durationMs: number;
}

export async function getVideoEndScreen(videoId: string): Promise<EndScreen | null> {
  if (!(await isTauriEnv())) return null;
  return invokeBackend<EndScreen | null>("get_video_end_screen", { videoId });
}

export async function getPaidPromotion(videoId: string): Promise<PaidPromotionLabel | null> {
  if (!(await isTauriEnv())) return null;
  return invokeBackend<PaidPromotionLabel | null>("get_paid_promotion", { videoId });
}

export async function getVideoCategory(videoId: string): Promise<string | null> {
  if (!(await isTauriEnv())) return null;
  return invokeBackend<string | null>("get_video_category", { videoId });
}

/** Storyboard specification for hover previews and seek thumbnails. */
export async function getVideoStoryboard(videoId: string): Promise<StoryboardLevel[]> {
  if (!(await isTauriEnv())) return [];
  return invokeBackend<StoryboardLevel[]>("get_video_storyboard", { videoId });
}

/** `background` marks a resolve nobody is waiting on yet (a prefetch, a hover
 * preview). The backend holds it while YouTube blocks the network. */
export async function getStreamInfo(videoId: string, refresh = false, background = false): Promise<StreamInfo> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning public fallback stream link.");
    return {
      streamId: videoId,
      localUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
      expiresAt: "never",
      variants: [
        {
          id: "mock-720p",
          localUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
          qualityLabel: "720p",
          mimeType: "video/mp4",
          width: 1280,
          height: 720,
          fps: 30,
          bitrate: null,
          isDefault: true,
          isPlayable: true,
          hasAudio: true,
          isVideoOnly: false,
          deliveryMethod: "progressive",
        },
      ],
      captions: [],
      audioTracks: [
        {
          id: "mock-audio",
          label: "Original audio",
          languageCode: "en",
          audioTrackType: "default",
          localUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
          mimeType: "audio/mp4",
          bitrate: null,
          isDefault: true,
          available: true,
        },
      ],
      hlsManifestUrl: null,
      dashManifestUrl: null,
    };
  }
  return invokeBackend<StreamInfo>("get_stream_info", { videoId, refresh, background });
}

export interface SabrDebugState {
  sessionId: string;
  videoId: string;
  effectiveUrl: string;
  requestCount: number;
  redirectCount: number;
  bytesUsed: number;
  done: boolean;
  lastError?: string | null;
  audioInitialized: boolean;
  videoInitialized: boolean;
  audioSegments: number;
  videoSegments: number;
  audioMaxSeq: number;
  videoMaxSeq: number;
  lastProtectionStatus: number;
}

export async function getSabrDebugState(
  sessionId: string,
): Promise<SabrDebugState | null> {
  if (!(await isTauriEnv())) return null;
  return invokeBackend<SabrDebugState | null>("get_sabr_debug_state", { sessionId });
}

export async function getChannelDetails(channelId: string): Promise<ChannelDetails> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock channel details.");
    return {
      id: channelId,
      name: "Mock Channel Name",
      description: "This is a mock channel description since Tauri was not detected.",
      avatarUrl: "📺",
      bannerUrl: "",
      subscriberCount: 154000,
      subscriberCountText: "154K subscribers",
      verified: true,
      tabs: [
        { kind: "home", title: "Home", selected: true },
        { kind: "videos", title: "Videos", params: "videos", selected: false },
      ],
    };
  }
  return invokeBackend<ChannelDetails>("get_channel_details", { channelId });
}

/** A channel's header, tabs and Home shelves, from one request. */
export async function getChannelPage(channelId: string): Promise<ChannelPage> {
  if (!(await isTauriEnv())) {
    const [details, home] = await Promise.all([getChannelDetails(channelId), getChannelTab(channelId)]);
    return { details, home };
  }
  return invokeBackend<ChannelPage>("get_channel_page", { channelId });
}

/** A channel's About panel, by the token its header carries. */
export async function getChannelAbout(token: string): Promise<ChannelAbout> {
  if (!(await isTauriEnv())) {
    throw new Error("The About panel requires the desktop app.");
  }
  return invokeBackend<ChannelAbout>("get_channel_about", { token });
}

/** Resolve a channel URL (handle / custom / user) to its canonical `UC…` id. */
export async function resolveChannelId(url: string): Promise<string> {
  if (!(await isTauriEnv())) {
    throw new Error("Channel resolution requires the desktop app.");
  }
  return invokeBackend<string>("resolve_channel_id", { url });
}

export async function getChannelTab(
  channelId: string,
  params?: string | null,
  pageToken?: string | null,
  query?: string | null,
): Promise<ChannelTabResponse> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock channel tab data.");
    
    let mockItems: ChannelItem[] = [];
    if (params?.includes("EgZzaG9ydHPyBgUKA5oBAA") || params?.includes("shorts")) {
      mockItems = [
        {
          type: "short",
          id: "mock-short-1",
          title: "Mock Shorts Content",
          thumbnailUrl: "https://images.unsplash.com/photo-1607799279861-4dd421887fb3?q=80&w=200",
          viewCountText: "50K views",
        },
      ];
    } else if (params?.includes("EglwbGF5bGlzdHPyBgQKAkIA") || params?.includes("playlists")) {
      mockItems = [
        {
          type: "playlist",
          id: "mock-playlist-1",
          title: "Mock Playlist Album",
          thumbnailUrl: "https://images.unsplash.com/photo-1607799279861-4dd421887fb3?q=80&w=300",
          videoCountText: "12 videos",
        },
      ];
    } else if (params?.includes("EgVwb3N0c_IGBAoCSgA") || params?.includes("posts") || params?.includes("community")) {
      mockItems = [
        {
          type: "post",
          id: "mock-post-1",
          authorName: "Mock Creator",
          authorAvatar: "📺",
          textContent: "Hello world! This is a beautiful mock community post since Tauri was not detected. Modern web design aesthetics are in full force!",
          publishedTimeText: "3 hours ago",
          likesCountText: "1.2K likes",
          commentCountText: "42",
          commentEndpointParams: null,
        },
      ];
    } else {
      mockItems = [
        {
          type: "video",
          id: "dQw4w9WgXcQ",
          title: "Mock Channel Video 1",
          channelName: "Mock Channel",
          thumbnailUrl: "https://images.unsplash.com/photo-1607799279861-4dd421887fb3?q=80&w=300",
          durationSeconds: 150,
          publishedText: "1 day ago",
          viewCountText: "10K views",
        },
      ];
    }

    return {
      channelId,
      items: mockItems,
      nextPageToken: null,
      sections: [],
      filters: [],
    };
  }
  return invokeBackend<ChannelTabResponse>("get_channel_tab", {
    channelId,
    params,
    pageToken,
    query,
  });
}

export async function getPlaylistDetails(
  playlistId: string,
  pageToken?: string | null,
): Promise<PlaylistDetailsResponse> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock playlist details.");
    return {
      id: playlistId,
      title: "Mock Playlist Title",
      description: "Mock playlist description.",
      channelName: "Mock Owner",
      videoCount: 1,
      viewCountText: "12K views",
      videos: [
        {
          id: "dQw4w9WgXcQ",
          title: "Mock Playlist Video 1",
          channelName: "Mock Owner",
          thumbnailUrl: "https://images.unsplash.com/photo-1607799279861-4dd421887fb3?q=80&w=300",
          durationSeconds: 120,
          publishedText: "3 days ago",
          viewCountText: "10K views",
        },
      ],
      nextPageToken: null,
    };
  }
  return invokeBackend<PlaylistDetailsResponse>("get_playlist_details", {
    playlistId,
    pageToken,
  });
}

/** A Mix's queue as a playlist. `videoId` seeds a Mix whose id names no video. */
export async function getMixPlaylist(playlistId: string, videoId?: string | null): Promise<PlaylistDetailsResponse> {
  if (!(await isTauriEnv())) throw new Error("Mixes require the desktop app.");
  return invokeBackend<PlaylistDetailsResponse>("get_mix_playlist", { playlistId, videoId: videoId ?? null });
}

export async function getComments(
  videoId: string,
  pageToken?: string | null,
): Promise<CommentsResponse> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock comments.");
    return {
      comments: [
        {
          id: "mock_c1",
          author: "Mock Commenter",
          authorThumbnail: null,
          text: "Wow! This application is incredibly fast and responsive!",
          publishedText: "2 hours ago",
          likeCount: 42,
          replyCount: 2,
        },
      ],
      nextPageToken: null,
    };
  }
  return invokeBackend<CommentsResponse>("get_comments", {
    videoId,
    pageToken,
  });
}

/** A Short's comments, through its reel's comment panel when it has one. */
export async function getShortComments(videoId: string, pageToken?: string | null): Promise<CommentsResponse> {
  if (!(await isTauriEnv())) return getComments(videoId, pageToken);
  return invokeBackend<CommentsResponse>("get_short_comments", { videoId, pageToken });
}

/** YouTube's Timed list for a video, from the token of its comment section's Newest order. */
export async function getTimedComments(videoId: string, sectionToken: string): Promise<Comment[]> {
  if (!(await isTauriEnv())) return [];
  return invokeBackend<Comment[]>("get_timed_comments", { videoId, sectionToken });
}

export async function getPostComments(
  postId: string,
  params?: string | null,
  pageToken?: string | null,
): Promise<CommentsResponse> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock post comments.");
    return {
      comments: [
        {
          id: "mock_pc1",
          author: "Mock Commenter",
          authorThumbnail: null,
          text: "Mock community post comment.",
          publishedText: "1 hour ago",
          likeCount: 12,
          replyCount: 0,
        },
      ],
      nextPageToken: null,
      commentCountText: "1",
    };
  }
  return invokeBackend<CommentsResponse>("get_post_comments", {
    postId,
    params,
    pageToken,
  });
}

/** A page of the video's chat. `replayOffsetMs` reads a replay at that point of the stream. */
export async function getLiveChat(
  videoId: string,
  continuation?: string | null,
  replayOffsetMs?: number | null,
): Promise<LiveChatResponse> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock live chat.");
    return { messages: [], continuation: null, pollingIntervalMs: 0, isReplay: false };
  }
  return invokeBackend<LiveChatResponse>("get_live_chat", {
    videoId,
    continuation,
    replayOffsetMs: replayOffsetMs == null ? null : Math.max(0, Math.round(replayOffsetMs)),
  });
}

/** One of Explore's destinations in `region`. */
export async function getExploreDestination(destination: ExploreDestinationId, region: string): Promise<ExplorePage> {
  if (!(await isTauriEnv())) return { title: null, tabs: [], shelves: [] };
  return invokeBackend<ExplorePage>("get_explore_destination", { destination, region });
}

/** A destination's tab, by the target its page named. */
export async function getExplorePage(target: ExploreTarget, region: string): Promise<ExplorePage> {
  if (!(await isTauriEnv())) return { title: null, tabs: [], shelves: [] };
  return invokeBackend<ExplorePage>("get_explore_page", { target, region });
}

/** A shelf's full grid: the first page from its target, later pages from the token. */
export async function getExploreGrid(
  target: ExploreTarget | null,
  continuation: string | null,
  region: string,
): Promise<ExploreGrid> {
  if (!(await isTauriEnv())) return { videos: [], continuation: null };
  return invokeBackend<ExploreGrid>("get_explore_grid", { target, continuation, region });
}

/** Suggestions for `query`; `region` is the viewer's two-letter country code. */
/** Opens the suggest host's connection so the first keystroke doesn't wait for one. */
export async function warmSearchSuggestions(): Promise<void> {
  if (!(await isTauriEnv())) return;
  await invokeBackend<void>("warm_search_suggestions");
}

/** The country YouTube places this connection in, or null when it names none. */
export async function detectContentCountry(): Promise<string | null> {
  if (!(await isTauriEnv())) return null;
  return invokeBackend<string | null>("detect_content_country");
}

export async function getSearchSuggestions(query: string, region?: string | null): Promise<SearchSuggestion[]> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock suggestions.");
    return ["tutorial", "crash course", "setup guide"].map((tail) => ({ text: `${query} ${tail}`, entity: null }));
  }
  return invokeBackend<SearchSuggestion[]>("get_search_suggestions", { query, region: region ?? null });
}

export async function parseSubscriptionExport(
  data: string,
): Promise<[string, string][]> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock parsed subscriptions.");
    return [
      ["UCsBjURrdU234nU351gVEfTA", "Fireship"],
      ["UCwRxwjk_c_92sAMeX4JzW4w", "Linus Tech Tips"],
    ];
  }
  return invokeBackend<[string, string][]>("parse_subscription_export", { data });
}

/** Videos refused for good (members-only, private, blocked here...) when they were opened. */
export async function getUnplayableVideoIds(): Promise<string[]> {
  if (!(await isTauriEnv())) return [];
  return invokeBackend<string[]>("get_unplayable_video_ids");
}

export async function getSubscriptionRotationFeed(): Promise<VideoSummary[]> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning empty subscriptions rotation.");
    return [];
  }
  return invokeBackend<VideoSummary[]>("get_subscription_rotation_feed");
}

export interface SubscriptionRssChannel {
  id: string;
  name?: string | null;
  avatarUrl?: string | null;
}

export interface SubscriptionRssFeed {
  videos: VideoSummary[];
  channels: SubscriptionRssChannel[];
  /** Channels whose uploads could be read neither from their feed nor their Videos tab. */
  failedChannelIds: string[];
  processed: number;
  total: number;
}

export async function getSubscriptionRssFeed(
  channelIds: string[],
  limit = 1500,
): Promise<SubscriptionRssFeed> {
  if (!(await isTauriEnv())) {
    console.warn("Tauri not detected. Returning mock subscription RSS feed.");
    return {
      videos: channelIds.slice(0, 4).map((channelId, index) => ({
        id: `mockrss${index}`.padEnd(11, "x").slice(0, 11),
        title: `Latest upload from subscribed channel ${index + 1}`,
        channelName: `Subscribed Channel ${index + 1}`,
        channelId,
        thumbnailUrl: "https://images.unsplash.com/photo-1607799279861-4dd421887fb3?q=80&w=640",
        publishedText: `${index + 1} days ago`,
        viewCountText: null,
        durationSeconds: null,
      })),
      channels: channelIds.map((id, index) => ({
        id,
        name: `Subscribed Channel ${index + 1}`,
        avatarUrl: null,
      })),
      failedChannelIds: [],
      processed: channelIds.length,
      total: channelIds.length,
    };
  }

  return invokeBackend<SubscriptionRssFeed>("get_subscription_rss_feed", {
    channelIds,
    limit,
  });
}

/**
 * Streaming variant of {@link getSubscriptionRssFeed}. The backend fetches
 * channels in batches and pushes the accumulated, re-sorted feed after each
 * batch, so the UI can fill in progressively instead of waiting for every
 * channel. `onBatch` fires once per emitted batch; the promise resolves when
 * the stream completes.
 */
/** Collaborations of the followed channels; a few more channels are looked at on each call. */
export async function scanSubscriptionCollaborations(channelIds: string[]): Promise<VideoSummary[]> {
  if (!(await isTauriEnv())) return [];
  return invokeBackend<VideoSummary[]>("scan_subscription_collaborations", { channelIds });
}

export interface SubscriptionPostsChannel {
  id: string;
  name?: string | null;
  avatarUrl?: string | null;
}

/** A recent community post of a followed channel. */
export interface SubscriptionPost {
  post: PostSummary;
  channelId: string;
  /** Epoch ms, read from the post's relative age when it was fetched. */
  publishedAt: number;
}

export interface SubscriptionPostsPage {
  posts: SubscriptionPost[];
  /** The page after this one, or null once every channel was read. */
  nextPage: number | null;
}

type WirePostsPage = {
  posts: Array<Omit<SubscriptionPost, "post"> & { post: Omit<PostSummary, "type"> }>;
  nextPage?: number | null;
};

/**
 * One page of the followed channels' recent posts: eight channels, ranked by `recentUploaderIds`
 * (channel ids, newest upload first), so the same arguments always give the same page.
 */
export async function getSubscriptionPosts(
  channels: SubscriptionPostsChannel[],
  recentUploaderIds: string[],
  page: number,
): Promise<SubscriptionPostsPage> {
  if (!(await isTauriEnv())) return { posts: [], nextPage: null };
  const result = await invokeBackend<WirePostsPage>("get_subscription_posts", {
    channels,
    recentUploaderIds,
    page,
  });
  return {
    posts: result.posts.map((item) => ({ ...item, post: { ...item.post, type: "post" } })),
    nextPage: result.nextPage ?? null,
  };
}

/** Forgets every channel's cached posts, so the next page reads each channel again. */
export async function forgetSubscriptionPosts(): Promise<void> {
  if (!(await isTauriEnv())) return;
  await invokeBackend<void>("forget_subscription_posts");
}

export async function streamSubscriptionRssFeed(
  channelIds: string[],
  onBatch: (feed: SubscriptionRssFeed) => void,
  limit = 1500,
): Promise<void> {
  if (!(await isTauriEnv())) {
    onBatch(await getSubscriptionRssFeed(channelIds, limit));
    return;
  }

  const { Channel } = await import("@tauri-apps/api/core");
  const channel = new Channel<SubscriptionRssFeed>();
  channel.onmessage = onBatch;
  await invokeBackend<void>("stream_subscription_rss_feed", {
    channelIds,
    limit,
    onEvent: channel,
  });
}
