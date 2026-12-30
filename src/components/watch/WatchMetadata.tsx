import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ThumbsUp, ThumbsDown, Shapes, Share2, Bookmark, BookmarkCheck, Download, Check, WandSparkles } from "lucide-react";
import { Button } from "../ui/Button";
import { WatchOwner } from "./WatchOwner";
import { IncognitoPill } from "../common/IncognitoPill";
import { usePlayerStore } from "../../store/usePlayerStore";
import { WatchNoteButton } from "../note/WatchNote";
import { useSettingsStore } from "../../store/useSettingsStore";
import { usePlaylistModalStore } from "../../store/usePlaylistModalStore";
import { useDownloadStore } from "../../store/useDownloadStore";
import { useIsDownloaded } from "../../lib/useDownloads";
import { useVideoReactions } from "../../lib/useVideoReactions";
import { usePlaybackSettled } from "../../lib/usePlaybackSettled";
import { useVideoCategory } from "../../lib/useVideoCategory";
import { videoCategoryLabel } from "../../lib/videoCategoryLabel";
import { useAppSettingsStore } from "../../store/useAppSettingsStore";
import { SETTINGS } from "../../lib/settings/schema";
import { useVideoSaved } from "../../lib/useVideoSaved";
import { formatCount } from "../../lib/utils";
import { likeCountLabel } from "../../lib/likeCount";
import { shareLink } from "../../lib/clipboard";
import { useUiStore } from "../../store/useUiStore";
import { getString } from "../../lib/i18n/index";
import { youtubeWatchUrl } from "../../lib/youtubeUrl";
import type { WatchMetadataProps } from "./types";
import { useWatchCommands } from "../../lib/watchCommands";
import { toggleWatchLaterWithToast } from "../../lib/watchLaterToggle";

export function WatchMetadata({
  currentVideo,
  videoData,
  dearrowData,
  rydData,
}: WatchMetadataProps) {
  const navigate = useNavigate();
  const dearrowEnabled = useSettingsStore((s) => s.dearrowEnabled);
  const dearrowBadgeEnabled = useSettingsStore((s) => s.dearrowBadgeEnabled);
  const rytdEnabled = useSettingsStore((s) => s.rytdEnabled);
  const openAddToPlaylist = usePlaylistModalStore((s) => s.openAddToPlaylist);
  const openVideoDownload = useDownloadStore((s) => s.openVideo);
  const isDownloaded = useIsDownloaded(currentVideo.id);
  const isSaved = useVideoSaved(currentVideo.id);
  const isPoppedOut = usePlayerStore((s) => s.videoPlayerMode === "window");
  const reactions = useVideoReactions(currentVideo, videoData);
  const [showingOriginal, setShowingOriginal] = useState(false);
  useWatchCommands((command) => {
    if (command === "like") reactions.like();
    else if (command === "dislike") reactions.dislike();
    else if (command === "add-to-playlist") openAddToPlaylist(saveTarget);
    else if (command === "watch-later") {
      void toggleWatchLaterWithToast(currentVideo, { title: currentVideo.title, image: currentVideo.thumbnailUrl, shape: "landscape" });
    }
  });

  const channelId = videoData?.channelId || currentVideo.channelId || "";
  const channelName = videoData?.channelName || currentVideo.channelName || getString("watch_unknown_channel");
  // Details arrive after playback has started, so the feed card's avatar stands in until then.
  const avatarUrl = videoData?.channelAvatarUrl || currentVideo.channelAvatarUrl || null;
  const hashtags = videoData?.hashtags ?? [];
  const badges = videoData?.badges ?? [];
  const categoryShown = useAppSettingsStore((s) => s.values[SETTINGS.VIDEO_CATEGORY_ENABLED] !== "false");
  const playbackSettled = usePlaybackSettled(currentVideo.id);
  const category = useVideoCategory(currentVideo.id, videoData?.category, categoryShown && playbackSettled);
  const categoryLabel = categoryShown && category ? videoCategoryLabel(category) : null;
  const searchFor = (text: string) => navigate(`/search?q=${encodeURIComponent(text)}`);

  const dearrowTitle = dearrowEnabled ? dearrowData?.title ?? null : null;
  const primaryTitle = dearrowTitle ?? currentVideo.title;
  const canCrossfade = !!dearrowTitle && dearrowTitle !== currentVideo.title;
  const showBadge = !!dearrowTitle && dearrowBadgeEnabled;

  const shareVideo = async () => {
    const result = await shareLink(currentVideo.title, youtubeWatchUrl(currentVideo.id));
    if (result === "shared") return;
    useUiStore.getState().showToast({
      message: getString(result === "copied" ? "share_link_copied" : "share_link_copy_failed"),
      variant: result === "copied" ? "success" : "error",
    });
  };

  const likeLabel = likeCountLabel(rytdEnabled ? rydData : null, videoData?.likeCountText) ?? getString("like");
  const dislikeLabel = rytdEnabled && rydData ? formatCount(rydData.dislikes) : getString("watch_dislike");
  const saveTarget = {
    ...currentVideo,
    title: primaryTitle,
    channelId,
    channelName,
    thumbnailUrl: dearrowData?.thumbnailUrl || currentVideo.thumbnailUrl || videoData?.thumbnailUrl,
    durationSeconds: currentVideo.durationSeconds ?? videoData?.durationSeconds ?? null,
  };

  return (
    <div className="flex flex-col gap-3">
      {/* The category arrives after playback starts; its line is kept free so the title doesn't move. */}
      {(hashtags.length > 0 || categoryShown) && (
        <div className="-mb-2 flex min-h-5 flex-wrap items-center gap-x-2 text-sm font-medium">
          {hashtags.map((tag) => (
            <button
              key={tag}
              dir="auto"
              onClick={() => searchFor(tag)}
              className="text-primary transition-opacity hover:opacity-80"
            >
              {tag}
            </button>
          ))}
          {categoryLabel && (
            <button
              type="button"
              title={getString("player_category")}
              onClick={() => searchFor(categoryLabel)}
              className="flex items-center gap-1.5 rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Shapes size={14} aria-hidden="true" />
              {categoryLabel}
            </button>
          )}
        </div>
      )}
      <div className="flex items-start gap-2">
        {canCrossfade ? (
          <h1
            onMouseEnter={() => setShowingOriginal(true)}
            onMouseLeave={() => setShowingOriginal(false)}
            className="grid cursor-default text-xl font-bold leading-snug tracking-tight text-chrome-neutral-100"
          >
            {/* Both titles are stacked; only the visible one may be selected, or a copy pastes both. */}
            <span dir="auto"
              className={`col-start-1 row-start-1 transition-opacity duration-200 ease-out ${
                showingOriginal ? "select-none opacity-0" : "select-text opacity-100"
              }`}
            >
              {primaryTitle}
            </span>
            <span dir="auto"
              aria-hidden
              className={`col-start-1 row-start-1 transition-opacity duration-200 ease-out ${
                showingOriginal ? "select-text opacity-100" : "select-none opacity-0"
              }`}
            >
              {currentVideo.title}
            </span>
          </h1>
        ) : primaryTitle ? (
          <h1 dir="auto" className="select-text text-xl font-bold leading-snug tracking-tight text-chrome-neutral-100">{primaryTitle}</h1>
        ) : (
          // A cold open starts playback from the video id alone; the title lands
          // a moment later. A placeholder bar reads better than an empty heading.
          <div className="h-7 w-3/5 animate-pulse rounded-md bg-chrome-neutral-800" aria-hidden />
        )}
        {showBadge && (
          <span title={getString("watch_dearrow_badge_hint")} className="mt-1 shrink-0 text-primary/70">
            <WandSparkles size={16} />
          </span>
        )}
        {/* Turning it off here wouldn't reach the pop-out window, which does the recording then. */}
        <IncognitoPill surface="video" id={currentVideo.id} canTurnOff={!isPoppedOut} />
      </div>

      {badges.length > 0 && (
        <div className="-mt-1 flex flex-wrap gap-1.5">
          {badges.map((badge) => (
            <span
              key={badge}
              className="rounded-full border border-chrome-neutral-800 px-2 py-0.5 text-xs font-medium text-chrome-neutral-400"
            >
              {badge}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <WatchOwner
          channelId={channelId}
          channelName={channelName}
          avatarUrl={avatarUrl}
          subscriberText={videoData?.subscriberCountText ?? null}
          badge={videoData?.channelBadge ?? null}
          collaborators={videoData?.collaborators ?? []}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-10 items-center divide-x divide-outline-soft overflow-hidden rounded-full bg-surface-container-low">
            <button
              onClick={reactions.like}
              aria-pressed={reactions.state === "liked"}
              className={`flex h-full items-center gap-2 px-4 text-sm font-medium transition-colors hover:bg-surface-container ${
                reactions.state === "liked" ? "text-chrome-white" : "text-chrome-neutral-200"
              }`}
            >
              <ThumbsUp size={18} fill={reactions.state === "liked" ? "currentColor" : "none"} />
              <span>{likeLabel}</span>
            </button>
            <button
              onClick={reactions.dislike}
              aria-pressed={reactions.state === "disliked"}
              className={`flex h-full items-center gap-2 px-4 text-sm font-medium transition-colors hover:bg-surface-container ${
                reactions.state === "disliked" ? "text-chrome-white" : "text-chrome-neutral-200"
              }`}
            >
              <ThumbsDown size={18} fill={reactions.state === "disliked" ? "currentColor" : "none"} />
              <span>{dislikeLabel}</span>
            </button>
          </div>

          <WatchNoteButton video={currentVideo} videoData={videoData} />
          <Button variant="tonal" onClick={() => void shareVideo()}>
            <Share2 size={18} />
            {getString("share")}
          </Button>
          <Button variant="tonal" onClick={() => openAddToPlaylist(saveTarget)}>
            {isSaved ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
            {getString(isSaved ? "watch_saved" : "save")}
          </Button>
          <Button variant="tonal" onClick={() => openVideoDownload(saveTarget)}>
            {isDownloaded ? <Check size={18} /> : <Download size={18} />}
            {getString(isDownloaded ? "downloaded" : "download")}
          </Button>
        </div>
      </div>
    </div>
  );
}
