import type { ReactNode } from "react";
import type {
  VideoSummary,
  VideoDetails,
  RelatedContentItem,
} from "../../types/video";
import type { DeArrowOverride, RydData } from "../../lib/api/foss";

export interface WatchLayoutSlots {
  player: ReactNode;
  metadata: ReactNode;
  description: ReactNode;
  comments: ReactNode;
  sidebar: ReactNode;
}

export interface WatchLayoutProps extends WatchLayoutSlots {
  /** "Tabs beside the player": the sidebar holds the tabs and only their content scrolls. */
  tabs?: boolean;
}

export interface FlowPlayerCoreProps {
  videoId: string;
  videoDetails: VideoDetails | null;
  onEnded?: () => void;
}

export interface WatchMetadataProps {
  currentVideo: VideoSummary;
  videoData: VideoDetails | null;
  dearrowData: DeArrowOverride | null;
  rydData: RydData | null;
}

export interface DescriptionCardProps {
  currentVideo: VideoSummary;
  videoData: VideoDetails | null;
  /** Off in the Info tab, which scrolls by itself, so the card is always open there (#919). */
  collapsible?: boolean;
}

export interface RelatedVideosProps {
  items: RelatedContentItem[];
  loading: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onSelect: (item: RelatedContentItem) => void;
  onAddToQueue?: (video: VideoSummary) => void;
  /** Off under a trailer opened from Movies & TV, which counts nowhere on the YouTube side. */
  countSeen?: boolean;
}

export interface CommentsSectionProps {
  videoId: string;
  hideHeader?: boolean;
  /** The video is a Short, whose comments come from its reel's own panel. */
  short?: boolean;
  postId?: string | null;
  postCommentParams?: string | null;
  /** Fills a side panel: the header stays and the list scrolls. */
  fill?: boolean;
  onClose?: () => void;
}

export interface LiveChatProps {
  videoId: string;
  /** A finished stream: its chat is replayed in step with the player. */
  isReplay?: boolean;
  /** Fills its container's height, as the fullscreen side panel, instead of a fixed card height. */
  fill?: boolean;
  /** Shows a close button in the header. */
  onClose?: () => void;
}

export interface WatchErrorStateProps {
  message: string;
  onRetryWithProxy?: () => void;
  onGoBack: () => void;
}
