import { useNavigate } from 'react-router-dom';
import { useSubscriptionStore } from '../../store/useSubscriptionStore';
import { useBlockedKeywordMatch, useFeedActionsStore } from '../../store/useFeedActionsStore';
import { useBlockedRevealStore } from '../../lib/blockedContent';
import { BlockedVideoCard } from './BlockedVideoCard';
import { useLiveStore } from '../../store/useLiveStore';
import { Plus, Ban, Bell, BellRing, Check, Info, ListStart, MoreVertical, Trash2, GripHorizontal, ThumbsUp, Eye, EyeOff, Clock, ListPlus, ListVideo, Download, User, Share2, HatGlasses } from 'lucide-react';
import type { VideoSummary } from '../../types/video';
import { Button } from '../ui/Button';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useCardArt } from './useCardArt';
import { getVideoDetails } from '../../lib/api/youtube';
import { useAppSettingsStore } from '../../store/useAppSettingsStore';
import { useChannelAvatar } from '../../lib/useChannelAvatar';
import { isUnavailableYoutubeThumbnail, isYoutubeVideoId, upgradeAvatarUrl, avatarSize } from '../../lib/thumbnails';
import { thumbnailColorSample } from '../../lib/thumbnailTiers';
import { IS_LINUX_RUNTIME, hoverMotion } from '../../lib/platform';
import { useProxiedImageUrl } from '../../lib/useProxiedImageUrl';
import { SETTINGS } from '../../lib/settings/schema';
import { getSettingDefinition } from '../../lib/settings/values';
import type { MenuAnchor } from '../ui/AnchoredPortalMenu';
import { MediaMenu, type MediaMenuAction } from '../ui/MediaMenu';
import { useAiReportAction } from './useAiReportAction';
import { shareLink } from '../../lib/clipboard';
import { youtubeWatchUrl } from '../../lib/youtubeUrl';
import { getString } from '../../lib/i18n/index';
import { useUpcomingReminderStore } from '../../store/useUpcomingReminderStore';
import { useWatchLaterStore } from '../../store/useWatchLaterStore';
import { useWatchedVideoIds } from '../../lib/useWatchedFilter';
import { isMusicVideo } from '../../lib/utils';
import { useWatchProgressPercent, useWatchProgressStore } from '../../store/useWatchProgressStore';
import { isWatched as isWatchedPosition, type WatchedThreshold } from '../../lib/watchedThreshold';
import { ThumbnailWatchProgress } from './ThumbnailWatchProgress';
import { VideoDetailsDialog } from './VideoDetailsDialog';
import { useUiStore } from '../../store/useUiStore';
import { showSaveToast, type SavedItem } from '../../lib/saveToast';
import { toggleWatchLaterWithToast } from '../../lib/watchLaterToggle';
import { useFeedbackToasts } from './useFeedbackToasts';
import { usePlaylistModalStore } from '../../store/usePlaylistModalStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useDownloadStore } from '../../store/useDownloadStore';
import { useDownloadsLibraryStore } from '../../store/useDownloadsLibraryStore';
import { findDownloadedRecord, useIsDownloaded } from '../../lib/useDownloads';
import { useDominantColor } from '../../lib/useDominantColor';
import { formatPublishedText, formatYouTubeRelativeTime } from '../../lib/publishedDate';
import { ColorWash, COLOR_WASH_HOST } from '../ui/ColorWash';
import { CardByline, CardPills, ChannelLabel, CollabAvatars, UpcomingBadge } from "./CardMeta";
import { collaboratorsByline } from "../../lib/collaborators";
import { backgroundTabClickProps, cardKeyboardProps, openedInBackgroundTab, routeForVideo } from '../../lib/openTarget';
import { openActions } from '../common/openActions';
import { canPlayIncognito, playVideoIncognito } from '../../lib/playVideoIncognito';
import { isNonYoutubeId } from '../../lib/titleId';
import { alignToEnd, growFromPoint } from "../../lib/direction";
import { VideoHoverPreview } from './VideoHoverPreview';
import { continueFromPreview } from '../../lib/inlinePreviewHandoff';
import { highlightTerms } from '../../lib/highlightTerms';
import { useNearViewport } from '../../lib/nearViewport';
import { useSettledDecoding } from '../../lib/useSettledDecoding';

export interface VideoCardProps {
  video: VideoSummary;
  onPlay: (video: VideoSummary) => void;
  onAddToQueue?: (video: VideoSummary) => void;
  onRemoveFromHistory?: (videoId: string) => void;
  onRemoveFromContinueWatching?: (videoId: string) => void;
  onRemoveFromLikes?: (videoId: string) => void;
  /** The playlist the list shows can drop the video; its menu offers that under `label`. */
  removeFromPlaylist?: { label: string; onRemove: (video: VideoSummary, item: SavedItem) => void };
  variant?: 'default' | 'grid' | 'history' | 'continue' | 'list' | 'compact' | 'search';
  hideChannelAvatar?: boolean;
  showDragHandle?: boolean;
  dragHandleProps?: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    ref?: React.Ref<HTMLButtonElement>;
  };
  isDragActive?: boolean;
  /** List rows in a playlist sorted by date added say when each video was added. */
  showAddedDate?: boolean;
  /** Why a feed shows this card, at the top of its menu. */
  reason?: string;
  /** A short line under the card's details saying why it is here. */
  reasonLine?: string;
  /**
   * The widest the thumbnail is drawn, in CSS px, so it loads the smallest file that stays sharp.
   * Rows know their own width; a grid card left without one lets the screen's pixel ratio decide.
   */
  thumbnailWidth?: number;
  /** Drawn over the thumbnail, such as a download's progress. */
  thumbnailOverlay?: React.ReactNode;
  /** Replaces what Remove download does in the menu, for a list that offers Undo. */
  onRemoveDownload?: () => void;
  /** Replaces the whole menu, for an item that isn't on YouTube. */
  menuActions?: MediaMenuAction[];
  /** The search a `search` row answers; its words are bold in the description excerpt. */
  searchQuery?: string;
}


// The widest each row layout draws its thumbnail: `w-48`, `sm:w-48` and `xl:w-[360px]`.
const ROW_THUMBNAIL_WIDTHS: Partial<Record<NonNullable<VideoCardProps['variant']>, number>> = {
  compact: 192,
  list: 192,
  search: 360,
};

function formatDuration(seconds?: number | null) {
  if (!seconds) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function LiveBadge({ className }: { className?: string }) {
  return (
    <div
      className={`z-10 flex items-center gap-1 rounded bg-primary px-1 py-px text-[11px] font-bold uppercase leading-tight tracking-wide text-on-primary ${className || ''}`}
    >
      <span className="live-dot h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
      Live
    </div>
  );
}

function getTitleClampStyle(maxLines: string | undefined): React.CSSProperties | undefined {
  const lines = Number(maxLines ?? getSettingDefinition(SETTINGS.VIDEO_TITLE_MAX_LINES).defaultValue);
  if (!Number.isFinite(lines) || lines <= 0) return undefined;
  return {
    display: '-webkit-box',
    WebkitLineClamp: Math.max(1, Math.min(3, Math.trunc(lines))),
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
  };
}

/**
 * A one-line title cut at the character. `line-clamp` cuts after the last whole word, which leaves
 * the end of a narrow row empty.
 */
const ONE_LINE_TITLE: React.CSSProperties = { overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' };

function VideoCardComponent({
  video,
  onPlay,
  onAddToQueue,
  onRemoveFromHistory,
  onRemoveFromContinueWatching,
  onRemoveFromLikes,
  removeFromPlaylist,
  variant = 'default',
  hideChannelAvatar,
  showDragHandle = true,
  dragHandleProps,
  isDragActive = false,
  showAddedDate = false,
  reason,
  reasonLine,
  thumbnailWidth,
  thumbnailOverlay,
  onRemoveDownload,
  menuActions: ownMenuActions,
  searchQuery = '',
}: VideoCardProps) {
  // Compiled by the React Compiler pilot (vite.config.ts): a feed renders this card more than anything else.
  "use memo";
  const navigate = useNavigate();
  const subscribe = useSubscriptionStore((s) => s.subscribe);
  const unsubscribe = useSubscriptionStore((s) => s.unsubscribe);
  const markUnwatched = useFeedActionsStore((s) => s.markUnwatched);
  const isMarkedWatched = useFeedActionsStore((s) => s.watchedVideoIds.has(video.id));
  const feedback = useFeedbackToasts();
  const showToast = useUiStore((s) => s.showToast);
  const openAddToPlaylist = usePlaylistModalStore((s) => s.openAddToPlaylist);
  const openVideoDownload = useDownloadStore((s) => s.openVideo);
  const removeDownloads = useDownloadsLibraryStore((s) => s.remove);
  const isDownloaded = useIsDownloaded(video.id);
  const [showMenu, setShowMenu] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const watchedThreshold = useAppSettingsStore((s) => s.values[SETTINGS.WATCHED_THRESHOLD]) as WatchedThreshold;
  const watchedInHistory = useWatchProgressStore((s) => {
    const entry = s.progress.get(video.id);
    return !!entry && isWatchedPosition(entry.watchedSeconds, entry.totalSeconds, watchedThreshold);
  });
  // The progress store leaves Shorts out; a Short's menu reads history itself, only while open.
  const shortsWatched = useWatchedVideoIds(showMenu && !!video.isShort);
  const isWatched = isMarkedWatched || watchedInHistory || shortsWatched.has(video.id);
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  // The hover wash samples its colour once the pointer first reaches the card, not for every card in a feed.
  const [washPrimed, setWashPrimed] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  // A lazy image waits until its card is on screen, and one inside a card `content-visibility`
  // skips never gets a head start, so a row scrolled in sat empty while its pictures were fetched.
  // Once the card nears the screen they load at once, two rows ahead of the reader.
  const imageLoading = useNearViewport(cardRef, true) ? "eager" : "lazy";
  const thumbnailRef = useRef<HTMLImageElement>(null);

  const isChannel = video.id.startsWith("channel:");
  // A file on this computer or a Movies & TV title has no channel, and nothing on YouTube to look
  // up its title or a preview by.
  const isLocalFile = isNonYoutubeId(video.id);
  const cleanId = isChannel ? video.id.replace("channel:", "") : video.id;
  const channelId = video.channelId || "";

  const markLive = useLiveStore((s) => s.markLive);
  const liveFromStore = useLiveStore((s) => s.liveIds.has(video.id));
  const isLiveVideo = !!video.isLive || liveFromStore;
  const publishedText = formatPublishedText(video);
  // A Short known from its card opens in the Shorts player, whatever the list.
  const route = routeForVideo(video);

  useEffect(() => {
    if (video.isLive) markLive(video.id);
  }, [video.id, video.isLive, markLive]);

  // A synchronous lookup against the shared set. Resolving this per card cost an
  // IPC round trip plus a parse of the whole playlist library, several hundred
  // times over, to label a single context-menu entry.
  const isSavedToWatchLater = useWatchLaterStore((s) => s.ids.has(video.id));
  const isReminded = useUpcomingReminderStore((s) => s.ids.has(video.id));
  const toggleReminder = useUpcomingReminderStore((s) => s.toggle);

  const titleClampStyle = getTitleClampStyle(
    useAppSettingsStore((state) => state.values[SETTINGS.VIDEO_TITLE_MAX_LINES])
  );

  // Only resolve via the hook when the feed didn't already supply an avatar —
  // the hook falls back to a getChannelDetails() network fetch per unknown
  // channel, which multiplied across a large feed floods the backend.
  const hookAvatarUrl = useChannelAvatar(
    isChannel || video.channelAvatarUrl ? null : channelId || null,
    cardRef,
  );
  const resolvedAvatarUrl = useProxiedImageUrl(
    upgradeAvatarUrl(video.channelAvatarUrl || hookAvatarUrl, avatarSize(36)),
  );
  // A collaboration names every channel; it opens the first, which is the uploader.
  const collaborators = video.collaborators ?? [];
  const isCollab = collaborators.length >= 2;
  const byline = isCollab ? collaboratorsByline(collaborators) : video.channelName;
  // Only a channel card draws this; asking for it on every video card cost each an IPC call.
  const channelCardAvatarUrl = useProxiedImageUrl(isChannel ? upgradeAvatarUrl(video.thumbnailUrl) : undefined);
  const {
    title: displayTitle,
    thumbnail: {
      src: displayThumbnail,
      onError: handleThumbnailError,
      onLoad: rememberThumbnailLoad,
      isLast: isLastThumbnail,
    },
  } = useCardArt(video, {
    isChannel,
    isLocalFile,
    isLive: isLiveVideo,
    thumbnailWidth: thumbnailWidth ?? ROW_THUMBNAIL_WIDTHS[variant],
    nearRef: cardRef,
  });
  const play = useCallback((event?: React.MouseEvent) => {
    if (openedInBackgroundTab(event, route, displayTitle)) return;
    if (route.startsWith("/shorts/")) navigate(route);
    else {
      onPlay(video);
      continueFromPreview(video.id);
    }
  }, [video, navigate, onPlay, route, displayTitle]);
  const tabClickProps = useMemo(() => backgroundTabClickProps(route, displayTitle), [route, displayTitle]);
  const cardKeys = useMemo(() => cardKeyboardProps(() => play(), route, displayTitle), [play, route, displayTitle]);
  const thumbnailWashSample = isYoutubeVideoId(video.id) ? thumbnailColorSample(video.id) : displayThumbnail;

  // Channels, live streams, premieres and local files have no storyboard to preview.
  const hoverPreview = isHovered && !isChannel && !isLiveVideo && !video.isUpcoming && !isLocalFile ? (
    <VideoHoverPreview
      videoId={video.id}
      durationSeconds={video.durationSeconds}
      thumbnailRef={thumbnailRef}
      clearTopEnd={variant === 'history' && Boolean(onRemoveFromHistory)}
    />
  ) : null;

  /*
    getImageData is a synchronous pixel readback: cheap on GPU-composited
    webviews, janky on Linux's CPU path (and it fires while the cursor sweeps
    across cards mid-scroll). The color-mix fallback covers Linux.
  */
  const washSample = washPrimed && !IS_LINUX_RUNTIME ? thumbnailWashSample : null;
  const dominantColor = useDominantColor(washSample);

  const handleMouseEnter = useCallback(() => {
    setIsHovered(true);
    setWashPrimed(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    setIsHovered(false);
  }, []);

  const { decoding: thumbnailDecoding, settle: settleThumbnailDecoding } = useSettledDecoding(displayThumbnail);

  const handleThumbnailLoad = useCallback((event: React.SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    if (
      isUnavailableYoutubeThumbnail(img) &&
      !isLastThumbnail
    ) {
      handleThumbnailError();
      return;
    }
    rememberThumbnailLoad();
    settleThumbnailDecoding(img);
  }, [handleThumbnailError, isLastThumbnail, rememberThumbnailLoad, settleThumbnailDecoding]);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    if (isChannel) return;
    e.preventDefault();
    e.stopPropagation();
    setMenuAnchor({ top: e.clientY, ...growFromPoint(e.clientX) });
    setShowMenu(true);
  }, [isChannel]);

  const openMenuFromDots = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setMenuAnchor({ top: rect.bottom + 4, ...alignToEnd(rect) });
    setShowMenu((prev) => !prev);
  }, []);

  const subTargetId = isChannel ? cleanId : channelId;
  const subStatus = useSubscriptionStore((s) =>
    subTargetId ? s.subscriptions.some((c) => c.id === subTargetId) : false,
  );
  const isHistoryCard = variant === 'history';
  const isContinueCard = variant === 'continue';
  const isSearchRow = variant === 'search';
  const isListVariant = variant === 'list' || isSearchRow;
  const showWatchProgress = useAppSettingsStore((s) => s.values[SETTINGS.SHOW_WATCH_PROGRESS] !== 'false');
  const historyPercent = useWatchProgressPercent(video.id);
  // History and Continue Watching always show where you are; elsewhere the bar follows the switch.
  const progressPercent = isHistoryCard || isContinueCard
    ? Math.min(100, Math.max(0, video.watchProgressPercent ?? 0))
    : showWatchProgress
        && !isChannel
        && !isLiveVideo
        && !video.isUpcoming
        && !video.isShort
        && !isMusicVideo(video)
        && !thumbnailOverlay
      ? historyPercent || (isMarkedWatched ? 100 : 0)
      : 0;
  const showsProgressBar = isHistoryCard || isContinueCard || progressPercent > 0;

  const handleSubscribeToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const idToToggle = isChannel ? cleanId : channelId;
    if (!idToToggle) return;
    if (subStatus) {
      unsubscribe(idToToggle, { learn: true });
    } else {
      subscribe(idToToggle, isChannel ? video.title : video.channelName, video.thumbnailUrl || undefined, { learn: true });
    }
  };

  const handleRemoveFromHistory = (e: React.MouseEvent) => {
    e.stopPropagation();
    onRemoveFromHistory?.(video.id);
  };

  const handleChannelNavigate = useCallback(async (e?: React.MouseEvent<HTMLElement>) => {
    e?.stopPropagation();
    if (isLocalFile) return;
    if (channelId) {
      navigate(`/channel/${channelId}`);
      return;
    }

    try {
      const details = await getVideoDetails(video.id);
      if (details.channelId) {
        navigate(`/channel/${details.channelId}`);
      }
    } catch (error) {
      console.warn("Failed to resolve channel for video card", error);
    }
  }, [channelId, isLocalFile, navigate, video.id]);



  const toastItem = { title: displayTitle, image: displayThumbnail, shape: "landscape" as const };

  const handleToggleWatchLater = () => toggleWatchLaterWithToast(video, toastItem);

  const handleAddToQueue = () => {
    const player = usePlayerStore.getState();
    const isDuplicate = player.currentVideo?.id === video.id
      || player.queue.some((item) => item.id === video.id);
    // addToQueue plays the video in the mini player when nothing is playing.
    const startsPlayback = !player.currentVideo && player.queue.length === 0;

    if (onAddToQueue) {
      onAddToQueue(video);
    } else {
      player.addToQueue(video);
    }

    if (isDuplicate) {
      showToast({ variant: "info", message: getString("queue_duplicate_toast") });
      return;
    }
    if (startsPlayback) {
      showToast({ variant: "success", message: getString("queue_started_toast") });
      return;
    }
    showSaveToast({
      destination: { kind: "queue" },
      item: toastItem,
      undo: () => {
        const { queue, removeFromQueue } = usePlayerStore.getState();
        const index = queue.map((item) => item.id).lastIndexOf(video.id);
        if (index >= 0) removeFromQueue(index);
      },
    });
  };

  const handleDownloadAction = async () => {
    if (!isDownloaded) {
      openVideoDownload(video);
      return;
    }
    if (onRemoveDownload) {
      onRemoveDownload();
      return;
    }
    const record = findDownloadedRecord(video.id, "video");
    if (!record) return;
    await removeDownloads([record.id]);
    showToast({
      variant: "success",
      message: getString("video_download_removed_toast"),
      image: video.thumbnailUrl,
    });
  };

  // ── Menu dropdown ───
  const handleShare = async () => {
    const result = await shareLink(displayTitle, youtubeWatchUrl(video.id));
    if (result === "copied") showToast({ variant: "success", message: getString("share_link_copied") });
    if (result === "failed") showToast({ variant: "error", message: getString("share_link_copy_failed") });
  };

  const feedActionFailed = () => showToast({ variant: "error", message: getString("feed_action_failed") });

  const handlePlayNext = () => {
    const result = usePlayerStore.getState().playVideoNext(video);
    showToast(
      result === "duplicate"
        ? { variant: "info", message: getString("queue_duplicate_toast") }
        : { variant: "success", message: getString("play_next_toast") },
    );
  };

  const handleMarkUnwatched = () =>
    markUnwatched(video.id)
      .then(() => showToast({ variant: "success", message: getString("mark_as_unwatched_toast") }))
      .catch(feedActionFailed);

  const aiReportActions = useAiReportAction(video);
  // Built when the menu opens: some twenty rows of labels and icons, and a feed renders every
  // card far more often than anyone opens a menu.
  const buildMenuActions = (): MediaMenuAction[] => ownMenuActions ?? [
    {
      id: "play-next",
      label: getString("play_next_video"),
      icon: <ListStart size={16} />,
      group: "library",
      onSelect: handlePlayNext,
    },
    ...(canPlayIncognito(video)
      ? [{
        id: "play-incognito",
        label: getString("menu_play_incognito"),
        icon: <HatGlasses size={16} />,
        group: "library" as const,
        onSelect: () => {
          playVideoIncognito(video);
          navigate(route);
        },
      }]
      : []),
    {
      id: "queue",
      label: getString("music_add_to_queue"),
      tileLabel: getString("menu_tile_queue"),
      icon: <ListPlus size={18} />,
      group: "quick",
      onSelect: handleAddToQueue,
    },
    {
      id: "watch-later",
      label: getString(isSavedToWatchLater ? "video_remove_from_watch_later" : "video_save_to_watch_later"),
      tileLabel: getString(isSavedToWatchLater ? "menu_tile_saved" : "menu_tile_save"),
      icon: <Clock size={18} />,
      group: "quick",
      active: isSavedToWatchLater,
      onSelect: handleToggleWatchLater,
    },
    {
      id: "playlist",
      label: getString("video_add_to_playlist"),
      tileLabel: getString("menu_tile_playlist"),
      icon: <ListVideo size={18} />,
      group: "quick",
      onSelect: () => openAddToPlaylist(video),
    },
    isDownloaded
      ? {
        id: "share",
        label: getString("share"),
        tileLabel: getString("menu_tile_share"),
        icon: <Share2 size={18} />,
        group: "quick",
        onSelect: handleShare,
      }
      : {
        id: "download",
        label: getString("download"),
        tileLabel: getString("menu_tile_download"),
        icon: <Download size={18} />,
        group: "quick",
        onSelect: handleDownloadAction,
      },
    ...(isDownloaded
      ? [{
        id: "remove-download",
        label: getString("video_remove_download"),
        icon: <Trash2 size={16} />,
        group: "library" as const,
        danger: true,
        onSelect: handleDownloadAction,
      }]
      : [{
        id: "share",
        label: getString("share"),
        icon: <Share2 size={16} />,
        group: "library" as const,
        onSelect: handleShare,
      }]),
    ...(video.isUpcoming && video.upcomingStartMs
      ? [{
        id: "remind-me",
        label: getString(isReminded ? "upcoming_reminder_enabled" : "upcoming_reminder_action"),
        icon: isReminded ? <BellRing size={16} /> : <Bell size={16} />,
        group: "library" as const,
        onSelect: () => void toggleReminder(video, video.upcomingStartMs ?? 0),
      }]
      : []),
    ...(onRemoveFromContinueWatching
      ? [{
        id: "remove-continue",
        label: getString("video_remove_from_continue_watching"),
        icon: <Trash2 size={16} />,
        group: "library" as const,
        danger: true,
        onSelect: () => onRemoveFromContinueWatching(video.id),
      }]
      : []),
    ...(onRemoveFromLikes
      ? [{
        id: "remove-like",
        label: getString("remove"),
        icon: <Trash2 size={16} />,
        group: "library" as const,
        danger: true,
        onSelect: () => onRemoveFromLikes(video.id),
      }]
      : []),
    ...(removeFromPlaylist
      ? [{
        id: "remove-from-playlist",
        label: removeFromPlaylist.label,
        icon: <Trash2 size={16} />,
        group: "library" as const,
        danger: true,
        onSelect: () => removeFromPlaylist.onRemove(video, toastItem),
      }]
      : []),
    ...openActions(route, displayTitle),
    {
      id: "channel",
      label: getString("video_view_channel"),
      icon: <User size={16} />,
      group: "go",
      onSelect: () => handleChannelNavigate(),
    },
    // The video engine never learns from music, so the row would do nothing there.
    ...(isMusicVideo(video)
      ? []
      : [{
        id: "more-like-this",
        label: getString("menu_more_like_this"),
        icon: <ThumbsUp size={16} />,
        group: "feed" as const,
        onSelect: () => feedback.moreLikeThis(video),
      }]),
    isWatched
      ? {
        id: "mark-unwatched",
        label: getString("mark_as_unwatched"),
        icon: <EyeOff size={16} />,
        group: "feed" as const,
        onSelect: handleMarkUnwatched,
      }
      : {
        id: "mark-watched",
        label: getString("menu_mark_watched"),
        icon: <Eye size={16} />,
        group: "feed" as const,
        onSelect: () => feedback.markWatched(video),
      },
    {
      id: "details",
      label: getString("details_metadata"),
      icon: <Info size={16} />,
      group: "go",
      onSelect: () => setShowDetails(true),
    },
    {
      id: "not-interested",
      label: getString("menu_not_interested"),
      icon: <Ban size={16} />,
      group: "feed",
      danger: true,
      onSelect: () => feedback.notInterested(video),
    },
    ...(video.channelId
      ? [{
        id: "block-channel",
        label: getString('shorts_menu_dont_recommend_channel'),
        icon: <EyeOff size={16} />,
        group: "feed" as const,
        danger: true,
        onSelect: () => feedback.blockChannel(video),
      }]
      : []),
    ...aiReportActions,
  ];

  const renderMenu = () => {
    if (showDetails) {
      return (
        <VideoDetailsDialog
          video={video}
          title={displayTitle}
          durationText={video.durationSeconds ? formatDuration(video.durationSeconds) : null}
          publishedText={publishedText}
          whyShown={reason}
          onClose={() => setShowDetails(false)}
        />
      );
    }
    if (!showMenu || !menuAnchor) return null;

    return (
      <MediaMenu
        anchor={menuAnchor}
        onClose={() => setShowMenu(false)}
        header={{ title: displayTitle, subtitle: byline, image: displayThumbnail, imageShape: "landscape" }}
        actions={buildMenuActions()}
        note={reason ? { title: getString("home_feed_why"), body: reason } : null}
      />
    );
  };

  if (isChannel) {
    return (
      <div 
        onClick={() => navigate(`/channel/${cleanId}`)}
        className="flex flex-col items-center justify-center p-6 bg-surface rounded-xl border border-chrome-zinc-800 hover:bg-chrome-zinc-900/50 transition-colors group cursor-pointer"
      >
        <div className={`w-24 h-24 rounded-full overflow-hidden mb-4 border border-chrome-zinc-800 ${hoverMotion("group-hover:scale-105 transition-transform duration-300")}`}>
          {channelCardAvatarUrl ? (
            <img
              src={channelCardAvatarUrl}
              alt={video.title}
              className="w-full h-full object-cover"
              loading={imageLoading}
            />
          ) : (
            <div className="w-full h-full bg-chrome-zinc-800 flex items-center justify-center text-xl font-bold text-chrome-zinc-400">
              {video.title.charAt(0).toUpperCase()}
            </div>
          )}
        </div>
        <h3 dir="auto" className="font-bold text-center text-chrome-zinc-100 line-clamp-1 group-hover:text-primary transition-colors">
          {video.title}
        </h3>
        <p className="text-xs text-chrome-zinc-400 mb-4">{video.publishedText || getString('search_role_channel')}</p>
        
        <Button
          variant={subStatus ? "secondary" : "primary"}
          size="sm"
          className="w-full"
          onClick={handleSubscribeToggle}
        >
          {subStatus ? (
            <span className="flex items-center gap-1.5"><Check size={14} /> {getString('subscribed')}</span>
          ) : (
            <span className="flex items-center gap-1.5"><Plus size={14} /> {getString('search_subscribe')}</span>
          )}
        </Button>
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div
        ref={cardRef}
        className={`group ${COLOR_WASH_HOST} flex w-full gap-2 rounded-xl p-1.5 -m-1.5`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onContextMenu={handleContextMenu}
      >
        <ColorWash active={isHovered} color={dominantColor} alpha={0.2} spread="row" />
        <div
          className="relative aspect-video w-48 shrink-0 cursor-pointer overflow-hidden rounded-xl bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          onClick={play}
          {...tabClickProps}
          {...cardKeys}
          aria-label={displayTitle}
        >
          {displayThumbnail ? (
            <img
              ref={thumbnailRef}
              src={displayThumbnail}
              alt={displayTitle}
              className="h-full w-full object-cover"
              loading={imageLoading}
              decoding={thumbnailDecoding}
              onLoad={handleThumbnailLoad}
              onError={handleThumbnailError}
            />
          ) : (
            <div className="h-full w-full bg-chrome-zinc-800" />
          )}
          {hoverPreview}
          {isLiveVideo ? (
            <LiveBadge className="absolute bottom-1 end-1" />
          ) : video.isUpcoming ? (
            <UpcomingBadge className="absolute bottom-1 end-1" />
          ) : video.durationSeconds ? (
            <div className={`absolute end-1 z-10 rounded bg-chrome-black/80 px-1 py-px text-[11px] font-medium leading-tight text-chrome-white ${showsProgressBar ? 'bottom-2' : 'bottom-1'}`}>
              {formatDuration(video.durationSeconds)}
            </div>
          ) : null}
          {showsProgressBar ? <ThumbnailWatchProgress percent={progressPercent} /> : null}
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <h3
            onClick={play}
          {...tabClickProps}
            style={titleClampStyle?.WebkitLineClamp === 1 ? ONE_LINE_TITLE : titleClampStyle}
            title={displayTitle}
            dir="auto"
            className="cursor-pointer pe-6 text-sm font-medium leading-snug text-chrome-neutral-100 transition-colors group-hover:text-primary"
          >
            {displayTitle}
          </h3>
          <button
            type="button"
            onClick={(e) => { void handleChannelNavigate(e); }}
            className="mt-1 truncate text-start text-[13px] text-chrome-neutral-400 transition-colors hover:text-chrome-neutral-300"
          >
            <ChannelLabel name={byline} verified={video.isVerified} />
          </button>
          <CardByline views={video.viewCountText} published={publishedText} className="text-[13px] text-chrome-neutral-500" />
          <CardPills video={video} />
        </div>

        {/* Over the title's end rather than in a column of its own, so the lines below run to the edge. */}
        <div className="absolute end-0 top-0.5">
          <button
            onClick={openMenuFromDots}
            className="rounded-full p-1 text-chrome-neutral-500 opacity-0 transition duration-150 ease-out hover:bg-chrome-neutral-800 hover:text-chrome-neutral-200 group-hover:opacity-100"
          >
            <MoreVertical size={18} />
          </button>
        </div>

        {renderMenu()}
      </div>
    );
  }

  if (isListVariant) {
    const {
      className: dragHandleClassName,
      style: dragHandleStyle,
      ...dragHandleRest
    } = dragHandleProps ?? {};

    return (
      <div
        ref={cardRef}
        className={`group ${COLOR_WASH_HOST} flex w-full flex-row rounded-xl px-1 ${isSearchRow ? 'items-start gap-4 py-2' : 'items-start gap-2.5 py-1.5 sm:items-center sm:gap-4 sm:py-2'}`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onContextMenu={handleContextMenu}
      >
        <ColorWash active={isHovered} color={dominantColor} alpha={0.2} spread="row" />
        {isSearchRow ? null : showDragHandle ? (
          <button
            type="button"
            aria-label={getString('reorder_item', video.title)}
            className={[
              '-ms-1 shrink-0 self-center rounded-md p-0.5 text-chrome-neutral-500 transition-colors duration-200 ease-out sm:ms-0 sm:p-1',
              'hover:text-chrome-neutral-300',
              isDragActive ? 'cursor-grabbing' : 'cursor-grab',
              dragHandleClassName,
            ].filter(Boolean).join(' ')}
            style={dragHandleStyle}
            onClick={(e) => e.stopPropagation()}
            {...dragHandleRest}
          >
            <GripHorizontal size={16} strokeWidth={2.5} className="sm:h-5 sm:w-5" />
          </button>
        ) : (
          <div className="hidden w-7 shrink-0 sm:block" aria-hidden="true" />
        )}

        <div
          className={`relative aspect-video shrink-0 cursor-pointer overflow-hidden rounded-lg bg-chrome-zinc-900 sm:rounded-xl ${isSearchRow ? 'w-56 md:w-72 xl:w-[360px]' : 'w-[136px] sm:w-48'}`}
          onClick={play}
          {...tabClickProps}
        >
          {displayThumbnail ? (
            <img
              ref={thumbnailRef}
              src={displayThumbnail}
              alt={displayTitle}
              className="h-full w-full object-cover"
              loading={imageLoading}
              decoding={thumbnailDecoding}
              onLoad={handleThumbnailLoad}
              onError={handleThumbnailError}
            />
          ) : (
            <div className="h-full w-full bg-chrome-zinc-800" />
          )}
          {hoverPreview}

          {isLiveVideo ? (
            <LiveBadge className="absolute bottom-1 end-1" />
          ) : video.isUpcoming ? (
            <UpcomingBadge className="absolute bottom-1 end-1" />
          ) : video.durationSeconds ? (
            <div className={`absolute end-1 z-10 rounded bg-chrome-black/80 px-1 py-px text-[11px] font-medium leading-tight tracking-wide text-chrome-white sm:text-[12px] ${showsProgressBar ? 'bottom-2' : 'bottom-1'}`}>
              {formatDuration(video.durationSeconds)}
            </div>
          ) : null}
          {showsProgressBar ? <ThumbnailWatchProgress percent={progressPercent} /> : null}
        </div>

        {isSearchRow ? (
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
            <h3
              onClick={play}
              {...tabClickProps}
              dir="auto"
              title={displayTitle}
              className="line-clamp-2 cursor-pointer text-base font-medium leading-snug text-chrome-neutral-100 transition-colors hover:text-[var(--color-primary)]"
            >
              {displayTitle}
            </h3>
            <CardByline views={video.viewCountText} published={publishedText} className="text-[13px] tabular-nums text-chrome-neutral-400" />
            <button
              type="button"
              onClick={(e) => { void handleChannelNavigate(e); }}
              className="flex min-w-0 items-center gap-2 self-start rounded-full py-0.5 pe-1 text-start text-[13px] text-chrome-neutral-400 transition-colors hover:text-chrome-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {isCollab ? (
                <span className="-m-1.5 shrink-0 scale-[0.67]"><CollabAvatars collaborators={collaborators} /></span>
              ) : (
                <span className="h-6 w-6 shrink-0 overflow-hidden rounded-full bg-chrome-zinc-800">
                  {resolvedAvatarUrl && <img src={resolvedAvatarUrl} alt="" className="h-full w-full object-cover" loading={imageLoading} />}
                </span>
              )}
              <ChannelLabel name={byline} verified={video.isVerified} />
            </button>
            {video.snippet && (
              <p dir="auto" className="line-clamp-2 max-w-3xl text-[13px] leading-relaxed text-chrome-neutral-400">
                {highlightTerms(video.snippet, searchQuery).map((piece, index) =>
                  piece.match ? <strong key={index} className="font-semibold text-chrome-neutral-200">{piece.text}</strong> : piece.text,
                )}
              </p>
            )}
            {reasonLine && <p className="truncate text-[13px] text-chrome-neutral-500">{reasonLine}</p>}
            <CardPills video={video} />
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5 sm:pt-0">
            <h3
              onClick={play}
            {...tabClickProps}
              style={titleClampStyle}
              dir="auto"
              title={displayTitle}
              className="line-clamp-2 cursor-pointer text-[14px] font-medium leading-[1.3] text-chrome-neutral-100 transition-colors hover:text-[var(--color-primary)]"
            >
              {displayTitle}
            </h3>
            <button
              type="button"
              onClick={(e) => { void handleChannelNavigate(e); }}
              className="mt-0.5 truncate text-start text-xs text-chrome-neutral-400 transition-colors hover:text-chrome-neutral-300 sm:text-[13px]"
            >
              <ChannelLabel name={byline} verified={video.isVerified} />
            </button>
            {showAddedDate && video.addedAtInPlaylist ? (
              <div className="truncate text-xs text-chrome-neutral-400 sm:mt-0.5 sm:text-[13px] sm:text-chrome-neutral-500">
                <span>
                  {getString("playlist_video_added_template", formatYouTubeRelativeTime(video.addedAtInPlaylist))}
                </span>
              </div>
            ) : (video.viewCountText || publishedText) ? (
              <div className="truncate text-xs text-chrome-neutral-400 sm:mt-0.5 sm:text-[13px] sm:text-chrome-neutral-500">
                {video.viewCountText && <bdi>{video.viewCountText}</bdi>}
                {video.viewCountText && publishedText && <span className="mx-1">•</span>}
                {publishedText && <bdi>{publishedText}</bdi>}
              </div>
            ) : null}
            {reasonLine && <p className="truncate text-xs text-chrome-neutral-500 sm:text-[13px]">{reasonLine}</p>}
            <CardPills video={video} />
          </div>
        )}

        <div className="relative shrink-0 self-start sm:self-center">
          <button
            type="button"
            aria-label={getString('more_options')}
            onClick={openMenuFromDots}
            className="-me-1 rounded-full p-1.5 text-chrome-neutral-300 transition duration-150 ease-out hover:bg-chrome-neutral-800 hover:text-chrome-neutral-100 sm:me-0 sm:mt-0.5 sm:p-1 sm:text-chrome-neutral-500 sm:opacity-0 sm:hover:text-chrome-neutral-200 sm:group-hover:opacity-100"
          >
            <MoreVertical size={18} />
          </button>
        </div>

        {renderMenu()}
      </div>
    );
  }

  const channelInitials = video.channelName?.substring(0, 1).toUpperCase() || '?';

  return (
    <div
      ref={cardRef}
      className={`video-card flex flex-col gap-3 group ${COLOR_WASH_HOST} rounded-xl p-1.5 -m-1.5`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onContextMenu={handleContextMenu}
    >
      <ColorWash active={isHovered} color={dominantColor} alpha={0.2} />
      <div
        className="relative w-full aspect-video rounded-xl overflow-hidden bg-chrome-zinc-900 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        onClick={play}
        {...tabClickProps}
        {...cardKeys}
        aria-label={displayTitle}
      >
        {displayThumbnail ? (
          <img
            ref={thumbnailRef}
            src={displayThumbnail}
            alt={displayTitle}
            className={`w-full h-full object-cover ${hoverMotion("transition-transform duration-300 group-hover:scale-[1.03]")}`}
            loading={imageLoading}
            decoding={thumbnailDecoding}
            onLoad={handleThumbnailLoad}
            onError={handleThumbnailError}
          />
        ) : (
          <div className="w-full h-full bg-chrome-zinc-800" />
        )}
        {hoverPreview}

        {isLiveVideo ? (
          <LiveBadge className={`absolute end-1 ${showsProgressBar ? 'bottom-2' : 'bottom-1'}`} />
        ) : video.isUpcoming ? (
          <UpcomingBadge className="absolute bottom-1 end-1" />
        ) : video.durationSeconds ? (
          <div className={`absolute end-1 z-10 bg-chrome-black/80 px-1 py-px rounded text-[12px] font-medium text-chrome-white leading-tight tracking-wide ${showsProgressBar ? 'bottom-2' : 'bottom-1'}`}>
            {formatDuration(video.durationSeconds)}
          </div>
        ) : null}

        {showsProgressBar ? <ThumbnailWatchProgress percent={progressPercent} /> : null}

        {isHistoryCard || isContinueCard ? (
          <>
            {isHistoryCard && onRemoveFromHistory ? (
              <button
                type="button"
                onClick={handleRemoveFromHistory}
                title={getString('music_remove_from_history')}
                aria-label={getString('music_remove_from_history')}
                className="absolute end-2 top-2 z-30 flex h-8 w-8 items-center justify-center rounded-full border border-chrome-white/15 bg-chrome-black/80 text-chrome-white opacity-0 transition-colors duration-200 ease-out hover:bg-chrome-red-950/50 hover:text-chrome-red-300 group-hover:opacity-100"
              >
                <Trash2 size={15} />
              </button>
            ) : null}
          </>
        ) : null}

        <div className="pointer-events-none absolute inset-0 bg-chrome-black/0 group-hover:bg-chrome-black/10 transition-colors duration-200" />
        {thumbnailOverlay}
      </div>

      <div className="flex gap-3 pe-1 relative z-10">
        {!hideChannelAvatar && (
          <div 
            onClick={(e) => { void handleChannelNavigate(e); }}
            className={`w-9 h-9 shrink-0 flex items-center justify-center cursor-pointer mt-0.5 hover:opacity-80 transition-opacity ${
              isCollab ? "" : "rounded-full bg-chrome-zinc-800 overflow-hidden"
            }`}
          >
            {isCollab ? (
              <CollabAvatars collaborators={collaborators} />
            ) : resolvedAvatarUrl ? (
              <img
                src={resolvedAvatarUrl}
                alt={video.channelName}
                className="h-full w-full object-cover"
                loading={imageLoading}
                decoding="async"
              />
            ) : (
              <span className="text-xs font-semibold text-chrome-zinc-400">{channelInitials}</span>
            )}
          </div>
        )}

        <div className="flex flex-col flex-1 min-w-0">
          <h3
            onClick={play}
          {...tabClickProps}
            style={titleClampStyle}
            dir="auto"
            title={displayTitle}
            className="text-chrome-zinc-100 text-sm font-medium leading-snug cursor-pointer hover:text-[var(--color-primary)] transition-colors"
          >
            {displayTitle}
          </h3>
          <div
            onClick={(e) => { void handleChannelNavigate(e); }}
            className={`text-chrome-zinc-400 text-[13px] mt-0.5 truncate transition-colors ${isLocalFile ? "" : "cursor-pointer hover:text-chrome-zinc-300"}`}
          >
            <ChannelLabel name={byline} verified={video.isVerified} />
          </div>

          {/* View Count + Published */}
          <CardByline views={video.viewCountText} published={publishedText} className="text-chrome-zinc-500 text-[13px]" />
          {reasonLine && <p className="truncate text-[13px] text-chrome-neutral-500">{reasonLine}</p>}
          <CardPills video={video} />
        </div>

        {/* Three-dot menu button */}
        <div className="relative shrink-0">
          <button
            onClick={openMenuFromDots}
            className="p-1 rounded-full text-chrome-zinc-500 hover:text-chrome-zinc-200 hover:bg-chrome-zinc-800 opacity-0 group-hover:opacity-100 transition duration-150 ease-out mt-0.5"
          >
            <MoreVertical size={18} />
          </button>
        </div>
      </div>

      {renderMenu()}
    </div>
  );
}

function VideoCardGate(props: VideoCardProps) {
  const matchBlockedKeyword = useBlockedKeywordMatch();
  const revealedVideoIds = useBlockedRevealStore((s) => s.revealedVideoIds);
  const keyword = matchBlockedKeyword(props.video);

  if (!keyword || revealedVideoIds.has(props.video.id)) {
    return <VideoCardComponent {...props} />;
  }

  return (
    <BlockedVideoCard
      video={props.video}
      keyword={keyword}
      listLayout={props.variant === 'list' || props.variant === 'compact' || props.variant === 'search'}
    />
  );
}

export const VideoCard = React.memo(VideoCardGate);
