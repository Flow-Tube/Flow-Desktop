export interface VideoSummary {
  id: string;
  title: string;
  channelName: string;
  channelId?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  publishedText?: string | null;
  /** Epoch ms a stored track's relative `publishedText` is pinned to. */
  publishedAt?: number | null;
  /** Epoch ms the backend read `publishedText` as when it fetched the card, in any language. */
  publishedAtMs?: number | null;
  /** Epoch ms a stored track was added to its playlist; missing for tracks saved before it was kept. */
  addedAtInPlaylist?: number | null;
  viewCountText?: string | null;
  channelAvatarUrl?: string | null;
  watchProgressPercent?: number | null;
  isLive?: boolean | null;
  /** The view count as a number, read from `viewCountText`. */
  viewCount?: number | null;
  /** A premiere or scheduled stream that has not started. */
  isUpcoming?: boolean;
  /** When an upcoming video starts, in epoch milliseconds. */
  upcomingStartMs?: number | null;
  /** A Short, known from the card itself rather than guessed from its length. */
  isShort?: boolean;
  isVerified?: boolean;
  isMembersOnly?: boolean;
  /** The card's own badges as YouTube labels them ("4K", "CC", "New"). */
  badges?: string[];
  /** The channels behind a collaboration, the lead first; empty for one channel. */
  collaborators?: Collaborator[];
  /** The description excerpt search results show. */
  snippet?: string | null;
  /** The channel's `/@handle` path when the card links to it, which the AI channel list matches. */
  channelHandle?: string | null;
  /** Set when Movies & TV opened it: a trailer plays here but counts nowhere on the YouTube side. */
  origin?: "titleTrailer";
}

/** One channel of a collaboration. */
export interface Collaborator {
  channelId: string;
  name: string;
  avatarUrl?: string | null;
  handle?: string | null;
  subscriberCountText?: string | null;
}

export interface RelatedContentItem {
  id: string;
  itemType: "video" | "playlist" | "mix" | string;
  title: string;
  channelName: string;
  channelId?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  publishedText?: string | null;
  publishedAtMs?: number | null;
  viewCountText?: string | null;
  videoId?: string | null;
  playlistId?: string | null;
  isMix: boolean;
  isLive?: boolean | null;
  channelAvatarUrl?: string | null;
  isUpcoming?: boolean;
  isVerified?: boolean;
  isMembersOnly?: boolean;
  /** A video card that opens the Shorts player. */
  isShort?: boolean;
  badges?: string[];
  collaborators?: Collaborator[];
  /** The channel's `/@handle` path when the card links to it. */
  channelHandle?: string | null;
}

export interface VideoChapter {
  title: string;
  startSeconds: number;
  endSeconds: number;
  thumbnailUrl?: string | null;
}

/** What a link in a description or comment points at. */
export type RichTarget =
  | { kind: "timestamp"; seconds: number }
  | { kind: "video"; videoId: string; startSeconds?: number | null }
  | { kind: "playlist"; playlistId: string }
  | { kind: "channel"; channelId: string }
  | { kind: "hashtag"; tag: string }
  | { kind: "url"; url: string };

export interface RichSpan {
  /** Offsets count UTF-16 code units, as JavaScript strings do. */
  start: number;
  length: number;
  target: RichTarget;
}

/** A custom emoji drawn over its range, or, with no length, a site icon or avatar inserted before a link. */
export interface RichEmoji {
  start: number;
  length: number;
  imageUrl: string;
  label: string;
}

/** A stretch YouTube draws on a rounded chip, such as a channel or site link. */
export interface RichHighlight {
  start: number;
  length: number;
}

/** A stretch of the text drawn in a different face. */
export interface RichStyle {
  start: number;
  length: number;
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
}

/** Text with its links, the custom emoji drawn over it and its bold, italic and struck-through stretches. */
export interface RichText {
  text: string;
  spans: RichSpan[];
  emojis: RichEmoji[];
  styles?: RichStyle[];
  highlights?: RichHighlight[];
}

/** The cards a creator places over the last seconds of a video. */
export interface EndScreen {
  elements: EndScreenElement[];
}

export type EndScreenStyle = "video" | "playlist" | "channel" | "website";

/** One end screen card, placed on the picture by fractions of its width and height. */
export interface EndScreenElement {
  style: EndScreenStyle;
  left: number;
  top: number;
  width: number;
  /** The card's own width over its height. */
  aspectRatio: number;
  startMs: number;
  endMs: number;
  title: string;
  /** "1,589,846 views", "by 3Blue1Brown", a channel's blurb or a site's name. */
  metadata?: string | null;
  imageUrl?: string | null;
  /** A video's "33:33". */
  lengthText?: string | null;
  /** A playlist's "16 videos". */
  playlistLength?: string | null;
  /** The channel card that asks the viewer to subscribe. */
  isSubscribe: boolean;
  target: RichTarget;
}

export interface DescriptionExtras {
  /** Headline numbers: "19M" "Likes". `hidden` is a like count the uploader hid. */
  factoids: { value: string; label: string; hidden?: boolean }[];
  /** Songs credited in the video. */
  music: { title: string; artist?: string | null; album?: string | null; thumbnailUrl?: string | null }[];
  /** The creator's own links. */
  links: { title: string; url: string; iconUrl?: string | null }[];
  /** The channel card the panel ends with. */
  channel?: {
    name: string;
    subtitle?: string | null;
    avatarUrl?: string | null;
    channelId?: string | null;
    /** What opens the channel's Videos tab, when the card offers it. */
    videosParams?: string | null;
    hasAbout?: boolean;
  } | null;
  /** "How this was made": YouTube's note on altered or synthetic content. */
  disclosure?: { title?: string | null; header?: string | null; body?: RichText | null } | null;
  /** YouTube's own AI summary of the video, which only some videos have. */
  summary?: AiSummary | null;
  /** The videos and links the creator mentions: the video's info cards, without their timing. */
  mentions?: DescriptionMention[];
}

export interface DescriptionMention {
  title: string;
  /** "by The Engineering Mindset", or a link's "Sign up". */
  subtitle?: string | null;
  /** "672K views · 4 years ago". */
  detail?: string | null;
  /** "10:44". */
  lengthText?: string | null;
  /** The picture of a link; a video's thumbnail comes from its id. */
  imageUrl?: string | null;
  target: RichTarget;
}

/** The summary of a video YouTube writes with its AI, with the words it shows around it. */
export interface AiSummary {
  /** "Summary". */
  label?: string | null;
  /** "AI-generated video summary". */
  title?: string | null;
  /** "AI can make mistakes, so double-check it." */
  disclaimer?: string | null;
  paragraphs: string[];
}

/** One slice of the "most replayed" graph, with how often it is replayed from 0 to 1. */
export interface HeatmapMarker {
  startMs: number;
  durationMs: number;
  intensity: number;
}

export interface RelatedPage {
  items: RelatedContentItem[];
  continuation?: string | null;
}

/** What a listed video is, from one small request that stays out of playback's way. */
export interface VideoMetadata {
  title: string;
  channelName: string;
  channelId?: string | null;
  durationSeconds?: number | null;
  viewCount?: number | null;
  /** The upload time, exact, in epoch milliseconds. */
  publishedAtMs?: number | null;
  isLive: boolean;
  category?: string | null;
}

export interface VideoDetails {
  id: string;
  title: string;
  channelName: string;
  channelId?: string | null;
  description?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  likeCountText?: string | null;
  viewCountText?: string | null;
  publishedText?: string | null;
  chapters?: VideoChapter[];
  isLive?: boolean | null;
  /** YouTube's category ("Gaming", "Education") from the player's microformat. */
  category?: string | null;
  /** "16 years ago", next to the absolute `publishedText`. */
  relativePublishedText?: string | null;
  channelAvatarUrl?: string | null;
  subscriberCountText?: string | null;
  channelBadge?: "verified" | "artist" | null;
  /** The channels of a collaboration, the uploader first; empty otherwise. */
  collaborators?: Collaborator[];
  hashtags?: string[];
  /** The tags the uploader gave the video. */
  tags?: string[];
  /** Labels such as "Unlisted" or "Members only" under the title. */
  badges?: string[];
  /** The chapters were generated by YouTube rather than the creator. */
  autoChapters?: boolean;
  heatmap?: HeatmapMarker[];
  /** The video YouTube would play next. */
  autoplayVideoId?: string | null;
  /** A finished stream whose chat can be replayed alongside it. */
  hasChatReplay?: boolean;
  /** The description with its links, when it could be read with them. */
  descriptionRich?: RichText | null;
  descriptionExtras?: DescriptionExtras;
}

export interface StreamInfo {
  streamId: string;
  localUrl: string;
  expiresAt: string;
  variants: StreamVariant[];
  captions: CaptionTrack[];
  audioTracks: AudioTrack[];
  hlsManifestUrl?: string | null;
  dashManifestUrl?: string | null;
  isLive?: boolean | null;
  sabr?: SabrStreamInfo | null;
  /** Seek-bar preview sheets, one entry per resolution, smallest first. */
  storyboard?: StoryboardLevel[];
  /** How a 360 video maps onto its sphere; absent for a flat video. */
  projection?: "equirectangular" | "equirectangular_top_bottom";
  /** How many dB louder than the site's target the video plays. */
  loudnessDb?: number | null;
}

/** One resolution of a video's preview frames: sheets of `columns` × `rows`, one frame every `intervalMs`. */
export interface StoryboardLevel {
  width: number;
  height: number;
  count: number;
  columns: number;
  rows: number;
  intervalMs: number;
  /** `$M` numbers the sheet. */
  urlTemplate: string;
}

export interface LiveChatSegment {
  text: string;
  emojiImageUrl?: string | null;
}

export type LiveChatMessageType = "text" | "superChat" | "membership";

export interface LiveChatMessage {
  id: string;
  author: string;
  authorPhotoUrl?: string | null;
  message: string;
  segments: LiveChatSegment[];
  timestamp?: string | null;
  messageType: LiveChatMessageType;
  isOwner: boolean;
  isModerator: boolean;
  isVerified: boolean;
  isMember: boolean;
  memberBadgeUrl?: string | null;
  superChatAmount?: string | null;
  superChatArgb?: number | null;
  superChatHeaderArgb?: number | null;
  /** Where in a replayed stream the message was sent. */
  videoOffsetMs?: number | null;
}

export interface LiveChatResponse {
  messages: LiveChatMessage[];
  continuation?: string | null;
  pollingIntervalMs: number;
  isReplay: boolean;
  /** Tokens that restart the chat as "Top chat" or as every message. */
  topChatContinuation?: string | null;
  allChatContinuation?: string | null;
  /** A replay token that jumps to another playback position. */
  seekContinuation?: string | null;
}

/** SABR (Server Adaptive Bit Rate) availability + local manifest endpoint. */
export interface SabrStreamInfo {
  available: boolean;
  manifestUrl?: string | null;
  expiresInSeconds?: number | null;
  requiresPoToken: boolean;
  reasonUnavailable?: string | null;
}

export interface StreamVariant {
  id: string;
  localUrl: string;
  qualityLabel: string;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  fps?: number | null;
  bitrate?: number | null;
  contentLength?: number | null;
  isDefault: boolean;
  isPlayable: boolean;
  hasAudio: boolean;
  isVideoOnly: boolean;
  deliveryMethod: string;
  // Range metadata serialized by the backend (used to build synthetic DASH).
  initRangeStart?: number | null;
  initRangeEnd?: number | null;
  indexRangeStart?: number | null;
  indexRangeEnd?: number | null;
  approxDurationMs?: number | null;
}

export interface CaptionTrack {
  id: string;
  label: string;
  languageCode: string;
  url: string;
  isAutoGenerated: boolean;
  /** A machine translation of another track, offered under Auto-translate. */
  isTranslation?: boolean;
}

export interface AudioTrack {
  id: string;
  label: string;
  languageCode?: string | null;
  audioTrackType?: string | null;
  localUrl: string;
  mimeType?: string | null;
  bitrate?: number | null;
  contentLength?: number | null;
  isDefault: boolean;
  /** Whether this track has a playable direct URL. Only the original track is offered, so this is always true. */
  available: boolean;
  initRangeStart?: number | null;
  initRangeEnd?: number | null;
  indexRangeStart?: number | null;
  indexRangeEnd?: number | null;
  approxDurationMs?: number | null;
  /** YouTube's stable-volume copy, not the normal one. */
  isStable?: boolean;
  /** The same audio in the other volume, where the video has both. */
  otherVolume?: AudioTrack | null;
}

export type SearchFeature =
  | "live"
  | "4k"
  | "hd"
  | "subtitles"
  | "creative_commons"
  | "360"
  | "hdr"
  | "vr180"
  | "3d"
  | "location";

export interface SearchVideosRequest {
  query: string;
  pageToken?: string | null;
  /** Relevance (the default) or view count; YouTube reorders by nothing else. */
  sortBy?: "relevance" | "views" | null;
  /** Server-side upload-date window. Omit/`any` for no filter. */
  uploadDate?: "any" | "hour" | "today" | "week" | "month" | "year" | null;
  /** Under 3 minutes, 3 to 20, or over 20. Omit/`any` for no filter. */
  duration?: "any" | "short" | "medium" | "long" | null;
  contentType?: "video" | "shorts" | "channel" | "playlist" | "movie" | null;
  /** Features that must all hold. */
  features?: SearchFeature[];
  /** Search for the query as typed, without YouTube's spelling correction. */
  exact?: boolean;
}

/** A channel among the search results. */
export interface SearchChannel {
  channelId: string;
  name: string;
  handle?: string | null;
  avatarUrl?: string | null;
  subscriberCountText?: string | null;
  videoCountText?: string | null;
  description?: string | null;
  isVerified: boolean;
}

/** A titled run of videos in the results ("Latest from Linus Tech Tips"). */
export interface SearchShelf {
  title: string;
  videos: VideoSummary[];
  /** How many of its page's videos came before it. */
  afterIndex?: number;
  /** How many videos show before "Show more", when YouTube folds the shelf. */
  collapsedCount?: number | null;
  /** Its place among its page's shelves and strips, in the order they arrived. */
  blockIndex?: number;
}

/** A run of community posts inside the results. */
export interface SearchPostShelf {
  title?: string | null;
  posts: PostSummary[];
  /** How many of its page's videos came before it. */
  afterIndex: number;
  /** Its place among its page's shelves and strips, in the order they arrived. */
  blockIndex?: number;
}

/** A strip of Shorts inside the results. */
export interface SearchShortsShelf {
  title?: string | null;
  shorts: Omit<ShortVideoSummary, "type">[];
  /** How many of its page's videos came before it. */
  afterIndex: number;
  /** Its place among its page's shelves and strips, in the order they arrived. */
  blockIndex?: number;
}

/** One autocomplete row; well-known people, places and things carry a knowledge card. */
export interface SearchSuggestion {
  text: string;
  entity: SuggestionEntity | null;
}

export interface SuggestionEntity {
  title: string;
  description: string | null;
  image: string | null;
}

/** YouTube's spelling correction: results already shown for `query`, or only suggested. */
export interface SearchCorrection {
  query: string;
  original?: string | null;
  applied: boolean;
}

export interface SearchVideosResponse {
  /** The video results, in order, without Shorts. */
  items: VideoSummary[];
  nextPageToken?: string | null;
  source: string;
  channels?: SearchChannel[];
  playlists?: Omit<PlaylistSummary, "type">[];
  shorts?: Omit<ShortVideoSummary, "type">[];
  shelves?: SearchShelf[];
  /** Each Shorts strip on its own; `shorts` holds all of them. */
  shortsShelves?: SearchShortsShelf[];
  /** Community posts, a strip at a time. */
  postShelves?: SearchPostShelf[];
  correction?: SearchCorrection | null;
}

/** One of a channel's tabs; `kind` comes from its URL, `title` arrives localised. */
export interface ChannelTab {
  kind: string;
  title: string;
  params?: string | null;
  selected: boolean;
}

export interface ChannelDetails {
  id: string;
  name: string;
  handle?: string | null;
  description?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  subscriberCount?: number | null;
  subscriberCountText?: string | null;
  videoCountText?: string | null;
  verified: boolean;
  tabs: ChannelTab[];
  /** Loads the About panel. */
  aboutToken?: string | null;
}

export interface ChannelLink {
  title: string;
  url: string;
  iconUrl?: string | null;
}

export interface ChannelAbout {
  description?: string | null;
  countryText?: string | null;
  joinedDateText?: string | null;
  viewCountText?: string | null;
  videoCountText?: string | null;
  subscriberCountText?: string | null;
  canonicalUrl?: string | null;
  links: ChannelLink[];
}

export interface ShortVideoSummary {
  type: "short";
  id: string;
  title: string;
  channelName?: string | null;
  channelId?: string | null;
  thumbnailUrl?: string | null;
  channelAvatarUrl?: string | null;
  viewCountText?: string | null;
  publishedText?: string | null;
  /** Epoch ms it was saved; missing for Shorts saved before it was kept. */
  addedAtInPlaylist?: number | null;
  durationSeconds?: number | null;
}

export interface PlaylistSummary {
  type: "playlist";
  id: string;
  title: string;
  thumbnailUrl?: string | null;
  videoCountText?: string | null;
}

export interface PollChoice {
  text: string;
  /** Share of the votes from 0 to 1, when the post shows results. */
  voteRatio?: number | null;
  voteCountText?: string | null;
}

export interface QuizChoice {
  text: string;
  isCorrect: boolean;
  explanation?: string | null;
}

/** What a post carries besides its text. A single image is a one-picture gallery. */
export type PostAttachment =
  | { kind: "images"; urls: string[] }
  | { kind: "poll"; choices: PollChoice[]; totalVotesText?: string | null }
  | { kind: "quiz"; choices: QuizChoice[]; totalVotesText?: string | null }
  | { kind: "video"; video: VideoSummary }
  | { kind: "playlist"; playlist: Omit<PlaylistSummary, "type"> };

export interface PostSummary {
  type: "post";
  id: string;
  authorName: string;
  /** The author's channel, so a blocked channel's posts stay hidden. */
  authorChannelId?: string | null;
  authorAvatar?: string | null;
  textContent?: string | null;
  attachment?: PostAttachment | null;
  likesCountText?: string | null;
  commentCountText?: string | null;
  commentEndpointParams?: string | null;
  publishedTimeText?: string | null;
}

export interface VideoItemSummary extends VideoSummary {
  type: "video";
}

/** A channel listed on another channel's page ("Featured Channels"). */
export interface ChannelSummaryItem {
  type: "channel";
  channelId: string;
  name: string;
  avatarUrl?: string | null;
  subscriberCountText?: string | null;
}

export type ChannelItem =
  | VideoItemSummary
  | ShortVideoSummary
  | PlaylistSummary
  | PostSummary
  | ChannelSummaryItem;

/** Where a section's "See all" leads: a tab's browse params or a playlist. */
export interface ChannelSectionMore {
  params?: string | null;
  playlistId?: string | null;
}

/** A titled run on a channel's Home tab, in the channel's own order. */
export interface ChannelSection {
  title: string;
  items: ChannelItem[];
  more?: ChannelSectionMore | null;
  isTrailer: boolean;
}

/** Chips and sort sheets reload by `continuation`; the Playlists sort menu re-browses with `params`. */
export interface ChannelFilterOption {
  label: string;
  selected: boolean;
  continuation?: string | null;
  params?: string | null;
}

export interface ChannelFilterGroup {
  title?: string | null;
  isDropdown: boolean;
  options: ChannelFilterOption[];
}

export interface ChannelTabResponse {
  channelId: string;
  items: ChannelItem[];
  nextPageToken?: string | null;
  /** Home's shelves; empty for a grid tab. */
  sections: ChannelSection[];
  filters: ChannelFilterGroup[];
}

export interface ChannelPage {
  details: ChannelDetails;
  home: ChannelTabResponse;
}

export interface PlaylistDetailsResponse {
  id: string;
  title: string;
  description?: string | null;
  channelName: string;
  videoCount?: number | null;
  viewCountText?: string | null;
  videos: VideoSummary[];
  nextPageToken?: string | null;
}

export interface CommentImage {
  url: string;
  width: number;
  height: number;
}

export interface Comment {
  id: string;
  author: string;
  authorThumbnail?: string | null;
  authorChannelId?: string | null;
  text: string;
  publishedText?: string | null;
  likeCount?: number | null;
  replyCount?: number | null;
  continuationToken?: string | null;
  /** The text with its links, timestamps and custom emoji. */
  richText?: RichText | null;
  likeCountText?: string | null;
  isPinned?: boolean;
  /** "Pinned by @Creator". */
  pinnedText?: string | null;
  isHearted?: boolean;
  /** "❤ by @Creator". */
  heartedByText?: string | null;
  isVerified?: boolean;
  /** The comment is by the video's own channel. */
  isCreator?: boolean;
  isArtist?: boolean;
  /** The creator's avatar on the heart they left. */
  creatorHeartThumbnail?: string | null;
  /** The creator's avatar on the replies of a thread they answered, and their channel name. */
  creatorReplyThumbnail?: string | null;
  creatorReplyName?: string | null;
  /** A GIF or picture shown under the text, with the size YouTube draws it at. */
  image?: CommentImage | null;
  /** Where YouTube's Timed list places the comment in the video, in milliseconds. */
  timedAtMs?: number | null;
}

/** One way to order the comments, and the token that loads them that way. */
export interface CommentSort {
  title: string;
  token: string;
  selected: boolean;
}

export interface CommentsResponse {
  comments: Comment[];
  nextPageToken?: string | null;
  commentCountText?: string | null;
  /** Top and Newest, from the first page's header. */
  sortOptions?: CommentSort[];
  /** The exact count from that header. */
  totalCount?: number | null;
  /** The creator turned comments off. */
  commentsDisabled?: boolean;
}

/** Explore's destinations, as Flow for Android lists them. */
export type ExploreDestinationId =
  | "live"
  | "gaming"
  | "music"
  | "news"
  | "sports"
  | "learning"
  | "fashion"
  | "podcasts"
  | "shopping"
  | "originals"
  | "courses";

/** A page to browse: a destination, one of its tabs, or a shelf's full grid. */
export interface ExploreTarget {
  browseId: string;
  params?: string | null;
}

export interface ExploreShelf {
  title: string;
  videos: VideoSummary[];
  /** Playlist and mix cards, on shelves that hold them instead of videos. */
  playlists?: PlaylistSummary[];
  shorts?: Omit<ShortVideoSummary, "type">[];
  /** Gaming's "Top live games". */
  games?: ExploreGame[];
  /** The grid "See all" opens. */
  more?: ExploreTarget | null;
}

export interface ExploreGame {
  title: string;
  boxArtUrl?: string | null;
  channelId: string;
}

export interface ExploreTab {
  title: string;
  target: ExploreTarget;
  selected: boolean;
}

export interface ExplorePage {
  title?: string | null;
  tabs: ExploreTab[];
  shelves: ExploreShelf[];
}

export interface ExploreGrid {
  videos: VideoSummary[];
  /** Shows and playlists, as Popular podcasts lists them. */
  playlists?: PlaylistSummary[];
  continuation?: string | null;
}
