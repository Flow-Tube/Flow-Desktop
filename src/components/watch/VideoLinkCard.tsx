import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { useRichTargetHandler } from "../../lib/useRichTargetHandler";
import { youtubeHqDefaultUrl } from "../../lib/thumbnails";

interface VideoLinkCardProps {
  videoId: string;
  startSeconds: number | null;
  title: string;
  /** "by The Engineering Mindset"; without one the card names YouTube. */
  subtitle?: string | null;
  /** "10:44", drawn over the thumbnail. */
  lengthText?: string | null;
}

/** A link to another video, drawn as its thumbnail and title, inside the description. */
export function VideoLinkCard({ videoId, startSeconds, title, subtitle, lengthText }: VideoLinkCardProps) {
  const openTarget = useRichTargetHandler();
  const thumbnail = useProxiedImageUrl(youtubeHqDefaultUrl(videoId));
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        openTarget({ kind: "video", videoId, startSeconds });
      }}
      className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-[var(--desc-raised)] p-3 text-start transition-opacity duration-200 ease-out hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-surface-container-highest">
        {thumbnail && <img src={thumbnail} alt="" className="h-full w-full object-cover" />}
        {lengthText && (
          <span className="absolute bottom-1 end-1 rounded bg-chrome-black/80 px-1 text-[10px] font-semibold tabular-nums text-chrome-white">
            {lengthText}
          </span>
        )}
      </span>
      <span className="min-w-0">
        <span dir="auto" className="block truncate text-sm font-medium text-chrome-neutral-100">{title}</span>
        <span dir="auto" className="block truncate text-xs text-chrome-neutral-400">{subtitle || "YouTube"}</span>
      </span>
    </button>
  );
}
