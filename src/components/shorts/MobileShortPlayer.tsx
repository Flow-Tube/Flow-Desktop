import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Ban,
  Bookmark,
  ChevronLeft,
  Download,
  Eye,
  EyeOff,
  FileText,
  Headphones,
  Link2,
  Loader2,
  MessageCircle,
  MonitorPlay,
  MoreHorizontal,
  Music2,
  Pause,
  PictureInPicture2,
  Play,
  Search,
  Share2,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { canGoBack } from "../../lib/appHistory";
import { getString } from "../../lib/i18n/index";
import { formatCount, isMusicVideo } from "../../lib/utils";
import { prefetchStreamInfo } from "../../lib/streamResolution";
import { useChannelAvatar } from "../../lib/useChannelAvatar";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { avatarSize, upgradeAvatarUrl } from "../../lib/thumbnails";
import { useOriginalTitle } from "../../lib/useOriginalTitle";
import { useVideoReactions } from "../../lib/useVideoReactions";
import { useWatchCommands } from "../../lib/watchCommands";
import { SHORTS_MUTE_ATTR } from "../../lib/shortsMute";
import { logInteraction } from "../../lib/api/recommendation";
import { useUiStore } from "../../store/useUiStore";
import { useDownloadStore } from "../../store/useDownloadStore";
import { useAudioOnlyVideoStore } from "../../store/useAudioOnlyVideoStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import { nativePipPlatform, toggleNativePip } from "../../lib/nativePip";
import { SHORT_ROOT_ATTR } from "../../lib/nativePlayer";
import { onCarPlayConnectedChange, opensAsSound } from "../../lib/iosCarPlayListening";
import { useShortIosSession } from "../../lib/useShortIosSession";
import { AudioOnlyCard } from "../player/AudioOnlyCard";
import { useFeedbackToasts } from "../video/useFeedbackToasts";
import { showSaveFailedToast, showSaveToast } from "../../lib/saveToast";
import { isShortSaved, removeShortFromLibrary, saveShortToLibrary } from "../../lib/savedShortsLibrary";
import { copyText, shareLink } from "../../lib/clipboard";
import { youtubeShortsUrl } from "../../lib/youtubeUrl";
import { SubscribeButton } from "../ui/SubscribeButton";
import { ShortVideoSurface } from "./ShortVideoSurface";
import { ShortSidePanel } from "./ShortSidePanel";
import { useShortsClearScreen } from "../../lib/shortTouchGesture";
import type { ShortItem, ShortsPanelState } from "../../types/shorts";
import type { AudioTrack, CaptionTrack, ShortVideoSummary, StreamVariant, VideoDetails, VideoSummary } from "../../types/video";
import type { RydData } from "../../lib/api/foss";

interface MobileShortPlayerProps {
  short: ShortItem;
  active: boolean;
  thumbnail?: string;
  details?: VideoDetails | null;
  rydData?: RydData | null;
  commentCountText?: string | null;
  dashUrl: string | null;
  videoUrl: string | null;
  audioUrl: string | null;
  audioTracks: AudioTrack[];
  selectedAudioTrackId: string | null;
  onSelectAudioTrack: (id: string) => void;
  variants: StreamVariant[];
  captions: CaptionTrack[];
  selectedQualityId: string;
  onSelectQuality: (variant: StreamVariant | "auto") => void;
  loading: boolean;
  unavailable: boolean;
  autoSkipping?: boolean;
  onRetry?: () => void;
  onPlaybackStarted?: () => void;
  muted: boolean;
  volume: number;
  playbackMode: string;
  autoScrollSeconds: number;
  panelState: ShortsPanelState;
  onRequestPanel: (panel: ShortsPanelState) => void;
  onToggleMute: () => void;
  onRequestAdvance: () => void;
  onRequestPrevious?: () => void;
  canGoNext?: boolean;
  canGoPrevious?: boolean;
  shortsQueue?: ShortItem[];
  activeIndex?: number;
  onMoreLikeThis: () => void;
  onUnavailable: () => void;
}

const SHADOW = "[text-shadow:0_1px_4px_rgba(0,0,0,0.85)]";

/**
 * Full-bleed mobile YouTube Shorts player: edge-to-edge 9:16 video, translucent top chrome,
 * right-hand vertical action rail with channel audio square, bottom-left channel/subscribe/caption
 * overlay, and a native-feeling bottom sheet for comments & description.
 */
export function MobileShortPlayer({
  short,
  active,
  thumbnail,
  details,
  rydData,
  commentCountText,
  dashUrl,
  videoUrl,
  audioUrl,
  audioTracks,
  selectedAudioTrackId,
  onSelectAudioTrack,
  variants,
  captions,
  selectedQualityId,
  onSelectQuality,
  loading,
  unavailable,
  autoSkipping = true,
  onRetry,
  onPlaybackStarted,
  muted,
  volume,
  playbackMode,
  autoScrollSeconds,
  panelState,
  onRequestPanel,
  onToggleMute,
  onRequestAdvance,
  onRequestPrevious,
  canGoNext = true,
  canGoPrevious = false,
  shortsQueue,
  activeIndex,
  onMoreLikeThis,
  onUnavailable,
}: MobileShortPlayerProps) {
  const navigate = useNavigate();
  const showToast = useUiStore((s) => s.showToast);
  const feedback = useFeedbackToasts();
  const likeFromSurfaceRef = useRef<() => void>(() => {});
  const containerRef = useRef<HTMLDivElement>(null);
  const [savedToLibrary, setSavedToLibrary] = useState(false);
  const [webMoreOpen, setWebMoreOpen] = useState(false);
  const [audioCardOpen, setAudioCardOpen] = useState(false);
  const [clearScreen, setClearScreen] = useShortsClearScreen();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [soundTileFailed, setSoundTileFailed] = useState(false);
  const moreOpenedAtRef = useRef(0);
  const [, setCarPlayTick] = useState(0);
  const isIos = nativePipPlatform();

  useEffect(() => onCarPlayConnectedChange(() => setCarPlayTick((n) => n + 1)), []);

  const channelId = short.channelId ?? details?.channelId ?? null;
  const fetchedAvatar = useChannelAvatar(channelId);
  const avatar = useProxiedImageUrl(upgradeAvatarUrl(short.channelAvatarUrl ?? fetchedAvatar, avatarSize(48)));
  const originalTitle = useOriginalTitle(short.id);
  const title =
    originalTitle ||
    (short.title.trim() && short.title !== "Short" ? short.title : details?.title?.trim() || short.title || getString("shorts_short"));
  const channelName = short.channelName.trim() || details?.channelName?.trim() || "Unknown channel";
  const resolvedThumbnailUrl = details?.thumbnailUrl ?? short.thumbnailUrl;
  const soundTileSrc = (!avatarFailed && avatar) || thumbnail || null;

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatar, short.id]);

  useEffect(() => {
    setSoundTileFailed(false);
  }, [soundTileSrc, short.id]);

  const { isAudioOnlyHere, switchToAudioOnly } = useShortIosSession({
    short,
    active,
    title,
    channelName,
    channelId,
    thumbnailUrl: resolvedThumbnailUrl ?? null,
    durationSeconds: details?.durationSeconds ?? null,
    playbackMode,
    canGoNext,
    canGoPrevious,
    shortsQueue,
    activeIndex,
    onRequestAdvance,
    onRequestPrevious,
  });
  const audioOnlyPlaying = useAudioOnlyVideoStore((s) => s.isPlaying);
  const audioOnlyLoading = useAudioOnlyVideoStore((s) => s.isLoading);
  const suppressVideoForCarPlay = active && (isAudioOnlyHere || opensAsSound(short.id));

  useEffect(() => {
    if (!isAudioOnlyHere) setAudioCardOpen(false);
  }, [isAudioOnlyHere]);

  const likeCountText = rydData
    ? formatCount(rydData.likes)
    : formatCount(short.likeCountText ?? details?.likeCountText) || getString("like");
  const dislikeCountText = rydData ? formatCount(rydData.dislikes) : getString("watch_dislike");
  const resolvedCommentCountText = formatCount(commentCountText ?? short.commentCountText) || "0";

  const video = useMemo<VideoSummary>(
    () => ({
      id: short.id,
      title,
      channelName,
      channelId,
      thumbnailUrl: resolvedThumbnailUrl,
      durationSeconds: details?.durationSeconds ?? 60,
      publishedText: details?.publishedText ?? short.publishedText ?? null,
      viewCountText: details?.viewCountText ?? short.viewCountText ?? null,
      channelAvatarUrl: short.channelAvatarUrl ?? null,
      isLive: false,
    }),
    [channelId, channelName, details?.durationSeconds, details?.publishedText, details?.viewCountText, resolvedThumbnailUrl, short, title],
  );

  const savedShort = useMemo<ShortVideoSummary>(
    () => ({
      type: "short",
      id: short.id,
      title,
      channelName: channelName || null,
      channelId,
      thumbnailUrl: resolvedThumbnailUrl,
      channelAvatarUrl: short.channelAvatarUrl ?? null,
      viewCountText: details?.viewCountText ?? short.viewCountText ?? null,
      publishedText: details?.publishedText ?? short.publishedText ?? null,
    }),
    [channelId, channelName, details?.publishedText, details?.viewCountText, resolvedThumbnailUrl, short, title],
  );

  const { state: reactionState, like, dislike } = useVideoReactions(video, { channelId });
  useWatchCommands((command) => {
    if (!active) return;
    if (command === "like") like();
    else if (command === "dislike") dislike();
  });
  useEffect(() => {
    likeFromSurfaceRef.current = () => {
      if (reactionState !== "liked") like();
    };
  });

  useEffect(() => {
    if (!active) return;
    // Close any lingering floating Watch mini-player when entering Shorts so it never covers the
    // Shorts action rail or caption.
    const player = usePlayerStore.getState();
    if (player.currentVideo && player.videoPlayerMode === "pip") {
      player.dismissVideoPlayer();
    }
    let live = true;
    isShortSaved(short.id)
      .then((saved) => {
        if (live) setSavedToLibrary(saved);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [active, short.id]);

  const panelOpen = active && panelState !== "none";
  const openChannel = () => {
    if (channelId) navigate(`/channel/${channelId}`);
  };
  const goBack = () => {
    if (canGoBack()) navigate(-1);
    else navigate("/");
  };

  const shareShort = async () => {
    const result = await shareLink(title, youtubeShortsUrl(short.id));
    if (result === "shared") return;
    showToast({
      variant: result === "copied" ? "success" : "error",
      message: getString(result === "copied" ? "shorts_link_copied" : "share_link_copy_failed"),
    });
  };

  const toggleSavedShort = async () => {
    const removing = savedToLibrary;
    const item = { title: savedShort.title, image: savedShort.thumbnailUrl, shape: "portrait" as const };
    try {
      if (removing) {
        await removeShortFromLibrary(short.id);
        setSavedToLibrary(false);
        showSaveToast({
          destination: { kind: "savedShorts" },
          item,
          removed: true,
          undo: async () => {
            await saveShortToLibrary(savedShort);
            setSavedToLibrary(true);
          },
        });
        return;
      }
      await saveShortToLibrary(savedShort);
      setSavedToLibrary(true);
      showSaveToast({
        destination: { kind: "savedShorts" },
        item,
        undo: async () => {
          await removeShortFromLibrary(short.id);
          setSavedToLibrary(false);
        },
      });
    } catch {
      showSaveFailedToast({ destination: { kind: "savedShorts" }, item, removed: removing, retry: toggleSavedShort });
    }
  };

  const triggerPictureInPicture = () => {
    const videoEl =
      document.querySelector<HTMLVideoElement>(`[${SHORT_ROOT_ATTR}="${short.id}"] video`) ??
      containerRef.current?.querySelector<HTMLVideoElement>("video") ??
      null;
    if (!videoEl) return;
    const result = toggleNativePip(videoEl);
    if (!result.ok) {
      showToast({ variant: "error", message: getString("ios_pip_failed") });
    }
  };

  const triggerListenAudioOnly = () => {
    if (isAudioOnlyHere) {
      useAudioOnlyVideoStore.getState().returnToVideo();
      return;
    }
    void switchToAudioOnly().catch((error) => {
      console.warn("Failed to listen to Short without video", error);
      showToast({ variant: "error", message: getString("ios_widget_failed") });
    });
  };

  const runMoreAction = (actionId: string) => {
    setWebMoreOpen(false);
    switch (actionId) {
      case "clearScreen": {
        const next = !clearScreen;
        setClearScreen(next);
        if (next) onRequestPanel("none");
        break;
      }
      case "pip":
        triggerPictureInPicture();
        break;
      case "listen":
        triggerListenAudioOnly();
        break;
      case "description":
        onRequestPanel("description");
        break;
      case "save":
        void toggleSavedShort();
        break;
      case "download":
        useDownloadStore.getState().openVideo(video);
        break;
      case "moreLikeThis":
        if (!isMusicVideo(video)) {
          void logInteraction(
            video.id,
            video.title,
            video.channelName,
            channelId ?? "",
            null,
            video.durationSeconds ?? null,
            false,
            true,
            "LIKED",
            1,
          ).catch(() => {});
        }
        onMoreLikeThis();
        showToast({ variant: "success", message: getString("shorts_showing_more_like_this") });
        break;
      case "notInterested":
        void feedback.notInterested(video);
        onRequestAdvance();
        break;
      case "dontRecommend":
        if (channelId) {
          void feedback.blockChannel(video);
          onRequestAdvance();
        }
        break;
      case "copy":
        void copyText(youtubeShortsUrl(short.id)).then((copied) => {
          showToast({
            variant: copied ? "success" : "error",
            message: getString(copied ? "shorts_link_copied" : "share_link_copy_failed"),
          });
        });
        break;
    }
  };

  const openMoreMenu = () => {
    moreOpenedAtRef.current = 0;
    setWebMoreOpen(true);
  };

  const openMoreMenuFromLongPress = () => {
    moreOpenedAtRef.current = performance.now();
    setWebMoreOpen(true);
  };

  const toggleClearScreen = () => {
    const next = !clearScreen;
    setClearScreen(next);
    if (next) onRequestPanel("none");
  };

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-chrome-black select-none">
      {/* Full-bleed vertical video canvas */}
      <div className="absolute inset-0">
        <ShortVideoSurface
          videoId={short.id}
          dashUrl={active && !suppressVideoForCarPlay ? dashUrl : null}
          videoUrl={active && !suppressVideoForCarPlay ? videoUrl : null}
          audioUrl={active && !suppressVideoForCarPlay ? audioUrl : null}
          audioTracks={audioTracks}
          selectedAudioTrackId={selectedAudioTrackId}
          onSelectAudioTrack={onSelectAudioTrack}
          onDoubleClickLike={() => likeFromSurfaceRef.current()}
          qualities={variants}
          captions={captions}
          selectedQualityId={selectedQualityId}
          onSelectQuality={onSelectQuality}
          poster={thumbnail}
          active={active && !suppressVideoForCarPlay}
          muted={muted}
          volume={volume}
          playbackMode={playbackMode}
          autoScrollSeconds={autoScrollSeconds}
          onRequestAdvance={onRequestAdvance}
          onPlaybackStarted={onPlaybackStarted}
          onError={() => onUnavailable()}
          hideControls={clearScreen}
          clearScreen={clearScreen}
          onToggleClearScreen={toggleClearScreen}
          onLongPressMenu={openMoreMenuFromLongPress}
        />
      </div>

      {/* Crisp dimmed backdrop while playing in Audio-Only mode (avoids poster crop jump) */}
      {active && suppressVideoForCarPlay && thumbnail && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden bg-chrome-black">
          <img src={thumbnail} alt="" className="h-full w-full object-cover opacity-65" />
          <div className="absolute inset-0 bg-chrome-black/30" />
        </div>
      )}

      {/* Inline Audio-Only status card while listening to this Short in CarPlay or Audio-Only mode */}
      {active && !clearScreen && isAudioOnlyHere && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-25 flex -translate-y-1/2 justify-start ps-4 pe-[78px]">
          <div className="pointer-events-auto flex w-full max-w-[280px] items-center gap-2 rounded-2xl border border-chrome-white/15 bg-chrome-black/75 p-2 text-chrome-white shadow-2xl backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setAudioCardOpen(true)}
              aria-label={getString("ios_audio_open_card", title)}
              className="flex min-w-0 flex-1 items-center gap-2.5 ps-1 text-start"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/25 text-primary">
                <Headphones className="h-[18px] w-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{getString("ios_audio_only")}</span>
                <span className="block truncate text-xs text-chrome-white/75">{channelName}</span>
              </span>
            </button>
            <button
              type="button"
              aria-label={getString(audioOnlyPlaying ? "pause" : "play")}
              disabled={audioOnlyLoading}
              onClick={() => useAudioOnlyVideoStore.getState().togglePlayPause()}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-chrome-white/15 text-chrome-white active:scale-90"
            >
              {audioOnlyLoading ? (
                <Loader2 className="h-[18px] w-[18px] animate-spin" />
              ) : audioOnlyPlaying ? (
                <Pause className="h-[18px] w-[18px]" fill="currentColor" />
              ) : (
                <Play className="ms-0.5 h-[18px] w-[18px]" fill="currentColor" />
              )}
            </button>
            <button
              type="button"
              aria-label={getString("ios_audio_only_show_video")}
              onClick={() => useAudioOnlyVideoStore.getState().returnToVideo()}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-chrome-white/15 text-chrome-white active:scale-90"
            >
              <MonitorPlay className="h-[18px] w-[18px]" />
            </button>
          </div>
        </div>
      )}

      {/* Loading / unavailable indicators */}
      {active && !suppressVideoForCarPlay && loading && !dashUrl && !videoUrl && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
          <Loader2 className="h-9 w-9 animate-spin text-chrome-white/85 drop-shadow" />
        </div>
      )}
      {active && unavailable && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-chrome-black/55 px-6 text-center">
          <div className="pointer-events-auto flex flex-col items-center gap-3">
            <p className="text-sm font-medium text-chrome-white/85">
              {getString(autoSkipping ? "shorts_skipping_unavailable_short" : "handoff_video_unavailable")}
            </p>
            {!autoSkipping && onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-full bg-chrome-white px-5 py-2 text-sm font-semibold text-chrome-black shadow-md transition-transform active:scale-95"
              >
                {getString("retry")}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Minimal YouTube-style top gradient bar: Back + "Shorts" on left, Search + Mute on right */}
      {active && !clearScreen && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-chrome-black/65 via-chrome-black/25 to-transparent px-3 pb-8 pt-[max(0.75rem,calc(env(safe-area-inset-top,0px)+6px))]">
          <div className="pointer-events-auto flex items-center gap-2.5">
            <button
              type="button"
              aria-label={getString("topbar_back")}
              onClick={goBack}
              className="grid h-9 w-9 place-items-center rounded-full bg-chrome-black/35 text-chrome-white backdrop-blur-md transition-transform active:scale-90"
            >
              <ChevronLeft className="h-5 w-5 rtl:-scale-x-100" />
            </button>
            <span className={`text-[19px] font-bold tracking-tight text-chrome-white ${SHADOW}`}>
              {getString("sidebar_shorts")}
            </span>
          </div>

          <div
            className={`pointer-events-auto flex items-center gap-1.5 ${
              suppressVideoForCarPlay ? "me-0" : captions.length > 0 ? "me-[84px]" : "me-[42px]"
            }`}
          >
            {isIos && !suppressVideoForCarPlay && (
              <button
                type="button"
                aria-label={getString("ios_shorts_pip" as Parameters<typeof getString>[0])}
                onClick={triggerPictureInPicture}
                className="grid h-9 w-9 place-items-center rounded-full bg-chrome-black/35 text-chrome-white backdrop-blur-md transition-transform active:scale-90"
              >
                <PictureInPicture2 className="h-[18px] w-[18px]" />
              </button>
            )}
            <button
              type="button"
              aria-label={getString("search")}
              onClick={() => navigate("/search")}
              className="grid h-9 w-9 place-items-center rounded-full bg-chrome-black/35 text-chrome-white backdrop-blur-md transition-transform active:scale-90"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              {...{ [SHORTS_MUTE_ATTR]: "" }}
              aria-label={muted ? "Unmute" : "Mute"}
              aria-pressed={muted}
              onClick={onToggleMute}
              className="grid h-9 w-9 place-items-center rounded-full bg-chrome-black/35 text-chrome-white backdrop-blur-md transition-transform active:scale-90"
            >
              {muted || volume === 0 ? <VolumeX className="h-[18px] w-[18px]" /> : <Volume2 className="h-[18px] w-[18px]" />}
            </button>
          </div>
        </div>
      )}

      {/* Bottom scrim + YouTube-exact bottom-left metadata (linked video, avatar + handle + Subscribe, 2-line title, sound) */}
      {active && !clearScreen && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-chrome-black/85 via-chrome-black/40 to-transparent ps-4 pe-[78px] pb-[calc(env(safe-area-inset-bottom,0px)+20px)] pt-28">
          <div className="flex flex-col gap-2.5">
            {short.linkedVideoId && (
              <button
                type="button"
                onClick={() => {
                  prefetchStreamInfo(short.linkedVideoId!);
                  navigate(`/watch/${short.linkedVideoId}`);
                }}
                className="pointer-events-auto inline-flex w-fit max-w-full items-center gap-1.5 rounded-full bg-chrome-black/55 px-3 py-1.5 text-xs font-semibold text-chrome-white backdrop-blur-md active:scale-95"
              >
                <Play className="h-3.5 w-3.5 shrink-0" fill="currentColor" />
                <span className="truncate">{short.linkedVideoTitle || getString("shorts_linked_video")}</span>
              </button>
            )}

            <div className="pointer-events-auto flex min-w-0 items-center gap-2.5">
              <button type="button" onClick={openChannel} className="shrink-0 active:scale-95">
                {avatar && !avatarFailed ? (
                  <img
                    src={avatar}
                    alt=""
                    onError={() => setAvatarFailed(true)}
                    className="h-9 w-9 rounded-full object-cover ring-1 ring-chrome-white/25"
                  />
                ) : (
                  <div className="grid h-9 w-9 place-items-center rounded-full bg-chrome-white/20 text-sm font-bold text-chrome-white backdrop-blur-sm">
                    {channelName.charAt(0).toUpperCase()}
                  </div>
                )}
              </button>
              <button
                dir="auto"
                type="button"
                onClick={openChannel}
                className={`min-w-0 truncate text-start text-[15px] font-semibold text-chrome-white ${SHADOW}`}
              >
                {channelName}
              </button>
              {channelId && (
                <SubscribeButton
                  channelId={channelId}
                  channelName={channelName}
                  avatarUrl={avatar || undefined}
                  size="sm"
                  className="shrink-0 !h-8 !rounded-full !bg-chrome-white !px-3.5 !py-0 !text-xs !font-bold !text-chrome-black active:scale-95"
                />
              )}
            </div>

            <button
              dir="auto"
              type="button"
              onClick={() => onRequestPanel("description")}
              className={`pointer-events-auto text-start text-[14px] leading-snug text-chrome-white/95 ${SHADOW}`}
            >
              <span className="line-clamp-2">{title}</span>
            </button>

            <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-chrome-white/85">
              <Music2 className="h-3.5 w-3.5 shrink-0 drop-shadow" />
              <span className={`truncate ${SHADOW}`}>Original sound · {channelName}</span>
            </div>
          </div>
        </div>
      )}

      {/* YouTube-exact right vertical action rail */}
      {active && !clearScreen && (
        <div className="absolute end-2.5 bottom-[calc(env(safe-area-inset-bottom,0px)+20px)] z-20 flex flex-col items-center gap-4">
          <RailAction
            ariaLabel={getString("like")}
            label={likeCountText}
            active={reactionState === "liked"}
            onClick={like}
            icon={<ThumbsUp className="h-6 w-6" fill={reactionState === "liked" ? "currentColor" : "none"} />}
          />
          <RailAction
            ariaLabel={getString("watch_dislike")}
            label={dislikeCountText}
            active={reactionState === "disliked"}
            onClick={dislike}
            icon={<ThumbsDown className="h-6 w-6" fill={reactionState === "disliked" ? "currentColor" : "none"} />}
          />
          <RailAction
            ariaLabel={getString("settings_comments")}
            label={resolvedCommentCountText}
            onClick={() => onRequestPanel("comments")}
            icon={<MessageCircle className="h-6 w-6" />}
          />
          <RailAction
            ariaLabel={getString("share")}
            label={getString("share")}
            onClick={() => void shareShort()}
            icon={<Share2 className="h-6 w-6" />}
          />
          <RailAction
            ariaLabel={getString("more_options")}
            label=""
            onClick={openMoreMenu}
            icon={<MoreHorizontal className="h-6 w-6" />}
          />
          {/* Signature YouTube Shorts rounded-square sound/channel tile */}
          <button
            type="button"
            aria-label={channelName}
            onClick={openChannel}
            className="mt-0.5 h-9 w-9 overflow-hidden rounded-lg border-[1.5px] border-chrome-white/85 bg-chrome-black/50 shadow-md active:scale-90"
          >
            {soundTileSrc && !soundTileFailed ? (
              <img
                src={soundTileSrc}
                alt=""
                onError={() => setSoundTileFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="grid h-full w-full place-items-center text-chrome-white">
                <Music2 className="h-4 w-4" />
              </div>
            )}
          </button>
        </div>
      )}

      {/* Flow-styled dark bottom sheet for Shorts 3-dot menu (matches MobileMediaSheet) */}
      <AnimatePresence>
        {webMoreOpen && (
          <motion.div
            key="shorts-more-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            data-flow-overlay="true"
            className="fixed inset-0 z-[135] flex items-end bg-chrome-black/60 backdrop-blur-[2px]"
            onClick={() => {
              if (performance.now() - moreOpenedAtRef.current < 350) return;
              setWebMoreOpen(false);
            }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={getString("more_options")}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 32, stiffness: 360 }}
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-outline-soft bg-surface-container text-chrome-neutral-100 shadow-2xl"
            >
              <div className="flex shrink-0 justify-center pt-2.5 pb-1">
                <div className="h-1 w-10 rounded-full bg-chrome-neutral-500/70" />
              </div>
              <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-3 pt-1">
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="line-clamp-1 text-[15px] font-semibold text-chrome-neutral-100">
                    {title}
                  </p>
                  <p dir="auto" className="mt-0.5 truncate text-xs text-chrome-neutral-400">
                    {channelName}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={getString("close")}
                  onClick={() => setWebMoreOpen(false)}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-container-high text-chrome-neutral-200 active:scale-90"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
                <div className="flex flex-col gap-3">
                  <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/50">
                    {[
                      {
                        id: "clearScreen",
                        label: getString((clearScreen ? "ios_shorts_show_overlay" : "ios_shorts_clear_screen") as Parameters<typeof getString>[0]),
                        icon: clearScreen ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />,
                      },
                      ...(isIos && !isAudioOnlyHere
                        ? [{ id: "pip", label: getString("ios_shorts_pip" as Parameters<typeof getString>[0]), icon: <PictureInPicture2 className="h-5 w-5" /> }]
                        : []),
                      ...(isIos
                        ? [{
                            id: "listen",
                            label: getString(isAudioOnlyHere ? "ios_audio_only_show_video" : "ios_audio_only_listen"),
                            icon: isAudioOnlyHere ? <MonitorPlay className="h-5 w-5" /> : <Headphones className="h-5 w-5" />,
                          }]
                        : []),
                      { id: "description", label: getString("shorts_description_title"), icon: <FileText className="h-5 w-5" /> },
                      {
                        id: "save",
                        label: getString(savedToLibrary ? "shorts_menu_remove_from_library" : "shorts_menu_save_to_library"),
                        icon: <Bookmark className="h-5 w-5" fill={savedToLibrary ? "currentColor" : "none"} />,
                      },
                      { id: "download", label: getString("shorts_menu_download"), icon: <Download className="h-5 w-5" /> },
                      { id: "moreLikeThis", label: getString("shorts_menu_more_like_this"), icon: <Sparkles className="h-5 w-5" /> },
                      { id: "copy", label: getString("shorts_menu_copy_link"), icon: <Link2 className="h-5 w-5" /> },
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => runMoreAction(item.id)}
                        className="flex min-h-[50px] w-full items-center gap-3.5 px-4 py-3 text-start text-[15px] font-medium text-chrome-neutral-100 active:bg-surface-container-highest"
                      >
                        <span className="grid h-5 w-5 shrink-0 place-items-center text-chrome-neutral-300">
                          {item.icon}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="overflow-hidden rounded-2xl bg-surface-container-high divide-y divide-outline-soft/50">
                    {[
                      { id: "notInterested", label: getString("shorts_menu_not_interested"), icon: <Ban className="h-5 w-5" /> },
                      ...(channelId
                        ? [{ id: "dontRecommend", label: getString("shorts_menu_dont_recommend_channel"), icon: <Ban className="h-5 w-5" /> }]
                        : []),
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => runMoreAction(item.id)}
                        className="flex min-h-[50px] w-full items-center gap-3.5 px-4 py-3 text-start text-[15px] font-medium text-chrome-red-400 active:bg-surface-container-highest"
                      >
                        <span className="grid h-5 w-5 shrink-0 place-items-center text-chrome-red-400">
                          {item.icon}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {audioCardOpen && isAudioOnlyHere && (
          <AudioOnlyCard key="shorts-audio-card" onClose={() => setAudioCardOpen(false)} />
        )}
      </AnimatePresence>

      {/* YouTube-style Comments / Description bottom sheet */}
      <AnimatePresence>
        {panelOpen && (
          <motion.div
            key="shorts-sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[80] flex items-end bg-chrome-black/50"
            onClick={() => onRequestPanel("none")}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 32, stiffness: 360 }}
              onClick={(e) => e.stopPropagation()}
              className="flex h-[68dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-outline-soft bg-surface-container pb-[env(safe-area-inset-bottom,0px)] shadow-2xl"
            >
              <div className="flex justify-center pt-2.5 pb-1">
                <div className="h-1 w-10 rounded-full bg-chrome-neutral-600/80" />
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <ShortSidePanel
                  short={short}
                  details={details}
                  rydData={rydData}
                  commentCountText={commentCountText}
                  panelState={panelState}
                  onClose={() => onRequestPanel("none")}
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function RailAction({
  icon,
  label,
  active = false,
  ariaLabel,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  ariaLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className="flex flex-col items-center gap-1 active:scale-90 transition-transform"
    >
      <span
        className={`grid h-11 w-11 place-items-center rounded-full bg-chrome-black/30 backdrop-blur-md ${
          active ? "text-primary" : "text-chrome-white"
        }`}
      >
        {icon}
      </span>
      {label ? (
        <span className={`max-w-[56px] truncate text-[12px] font-semibold tabular-nums text-chrome-white ${SHADOW}`}>
          {label}
        </span>
      ) : null}
    </button>
  );
}

export type { MutableRefObject };
