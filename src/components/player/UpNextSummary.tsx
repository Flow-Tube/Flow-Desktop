import { getString } from "../../lib/i18n/index";
import type { VideoSummary } from "../../types/video";
import { useCardArt } from "../video/useCardArt";

const THUMBNAIL_WIDTH = 96;

/**
 * A video's thumbnail, title and channel with the art its card shows, DeArrow's included, so the
 * Next preview, the autoplay countdown and the related column never name one video two ways.
 */
export function UpNextSummary({ video, label }: { video: VideoSummary; label?: string }) {
  const { title, thumbnail } = useCardArt(video, { thumbnailWidth: THUMBNAIL_WIDTH });

  return (
    <span className="flex min-w-0 gap-3">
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
      <span className="flex min-w-0 flex-col text-start">
        {label && (
          <span className="text-[11px] font-semibold uppercase tracking-wide text-chrome-neutral-400">{label}</span>
        )}
        <span dir="auto" className="line-clamp-2 text-sm font-medium">{title || getString("player_up_next")}</span>
        {video.channelName && (
          <span dir="auto" className="truncate text-xs text-chrome-neutral-400">{video.channelName}</span>
        )}
      </span>
    </span>
  );
}
