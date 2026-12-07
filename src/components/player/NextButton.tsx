import { SkipForward } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { useNextOnSkip } from "../../lib/useNextOnSkip";
import { usePlayerStore } from "../../store/usePlayerStore";
import type { VideoSummary } from "../../types/video";
import { useCardArt } from "../video/useCardArt";

const PREVIEW_THUMBNAIL_WIDTH = 96;

/** The player bar's Next button. Hovering it shows what it would open. */
export function NextButton({ className }: { className: string }) {
  const next = useNextOnSkip();
  // A stub from YouTube's pick alone has no title until it opens, so there is nothing to show yet.
  const preview = next?.title ? next : null;
  const skip = () => usePlayerStore.getState().playNext(true);

  return (
    <span className="group/next relative flex">
      <button
        type="button"
        title={preview ? undefined : getString("next")}
        aria-label={getString("next")}
        onClick={skip}
        className={className}
      >
        <SkipForward size={19} fill="currentColor" />
      </button>
      {preview && <NextPreview video={preview} onPlay={skip} />}
    </span>
  );
}

/** Shown with the same title and thumbnail as the video's card elsewhere, DeArrow's included. */
function NextPreview({ video, onPlay }: { video: VideoSummary; onPlay: () => void }) {
  const { title, thumbnail } = useCardArt(video, { thumbnailWidth: PREVIEW_THUMBNAIL_WIDTH });

  return (
    // Padding rather than margin bridges the gap, so the pointer can travel up to the card without it closing.
    <span className="invisible absolute bottom-full start-0 z-50 pb-2 opacity-0 transition-opacity duration-150 group-focus-within/next:visible group-focus-within/next:opacity-100 group-hover/next:visible group-hover/next:opacity-100">
      <button
        type="button"
        tabIndex={-1}
        onClick={onPlay}
        className="flex w-72 gap-3 rounded-xl border border-chrome-toast-border bg-chrome-toast/95 p-2 text-start text-chrome-neutral-100 shadow-2xl hover:bg-chrome-toast"
      >
        {thumbnail.src ? (
          <img
            src={thumbnail.src}
            alt=""
            onError={thumbnail.onError}
            onLoad={thumbnail.onLoad}
            className="aspect-video w-24 shrink-0 rounded-lg object-cover"
          />
        ) : (
          <span className="aspect-video w-24 shrink-0 rounded-lg bg-chrome-zinc-800" />
        )}
        <span className="flex min-w-0 flex-col">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-chrome-neutral-400">
            {getString("player_up_next")}
          </span>
          <span dir="auto" className="line-clamp-2 text-sm font-medium">{title}</span>
          {video.channelName && (
            <span dir="auto" className="truncate text-xs text-chrome-neutral-400">{video.channelName}</span>
          )}
        </span>
      </button>
    </span>
  );
}
