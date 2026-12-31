import { useNavigate } from "react-router-dom";
import { Music2, Play } from "lucide-react";
import { getString } from "../../lib/i18n/index";
import { prefetchStreamInfo } from "../../lib/streamResolution";
import { useChannelAvatar } from "../../lib/useChannelAvatar";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { upgradeAvatarUrl, avatarSize } from "../../lib/thumbnails";
import { formatCount } from "../../lib/utils";
import { SubscribeButton } from "../ui/SubscribeButton";
import type { ShortItem } from "../../types/shorts";
import type { VideoDetails } from "../../types/video";
import { useOriginalTitle } from "../../lib/useOriginalTitle";

interface ShortMetadataProps {
  short: ShortItem;
  details?: VideoDetails | null;
  onOpenDescription: () => void;
  /** `overlay`: over the bottom of the video, when a narrow window has no room for the column. */
  variant?: "column" | "overlay";
}

export function ShortMetadata({
  short,
  details,
  onOpenDescription,
  variant = "column",
}: ShortMetadataProps) {
  const navigate = useNavigate();
  const channelId = short.channelId ?? details?.channelId ?? null;
  const fetchedAvatar = useChannelAvatar(channelId);
  const avatar = useProxiedImageUrl(upgradeAvatarUrl(short.channelAvatarUrl ?? fetchedAvatar, avatarSize(48)));
  const originalTitle = useOriginalTitle(short.id);
  const title = originalTitle || (short.title.trim() && short.title !== "Short" ? short.title : details?.title || short.title);
  const channelName = short.channelName.trim() || details?.channelName || "Unknown channel";
  const viewText = formatCount(short.viewCountText ?? details?.viewCountText);
  const viewStatText = viewText ? `${viewText} views` : null;
  const openChannel = () => short.channelId && navigate(`/channel/${short.channelId}`);
  const overlay = variant === "overlay";
  const avatarClass = overlay ? "h-9 w-9" : "h-12 w-12";

  const channel = (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={openChannel}
        className="row-span-2"
      >
        {avatar ? (
          <img
            src={avatar}
            alt=""
            className={`${avatarClass} rounded-full object-cover`}
          />
        ) : (
          <div className={`grid ${avatarClass} place-items-center rounded-full bg-surface-container-high text-base font-bold text-chrome-neutral-300`}>
            {channelName.charAt(0).toUpperCase()}
          </div>
        )}
      </button>

      <button dir="auto"
        type="button"
        onClick={openChannel}
        className={`max-w-full justify-self-start truncate text-start font-bold text-chrome-neutral-100 hover:text-chrome-white ${
          overlay ? "text-base" : "text-lg"
        }`}
      >
        {channelName}
      </button>

      {channelId && (
        <SubscribeButton
          channelId={channelId}
          channelName={channelName}
          avatarUrl={avatar || undefined}
          size="sm"
          className="!bg-chrome-white !px-4 !py-1.5 !text-sm !font-bold !text-chrome-black hover:!bg-chrome-neutral-200"
        />
      )}
    </div>
  );

  if (overlay) {
    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 bg-gradient-to-t from-chrome-black/70 to-transparent px-4 pb-10 pt-12 [&_button]:pointer-events-auto">
        {channel}
        <button dir="auto"
          type="button"
          className="text-start text-sm leading-snug text-chrome-neutral-100 transition-colors hover:text-chrome-white"
          onClick={onOpenDescription}
        >
          {/* WebKit ignores line-clamp on a button itself. */}
          <span className="line-clamp-2">{title}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mb-4 flex w-[260px] flex-col gap-4 lg:w-[280px]">
      {channel}

      <button dir="auto"
        type="button"
        className="line-clamp-4 text-start text-base leading-relaxed text-chrome-neutral-200 transition-colors hover:text-chrome-white"
        onClick={onOpenDescription}
      >
        {title}
      </button>

      {viewStatText && (
        <span className="w-fit rounded-full bg-chrome-black/60 px-2.5 py-1 text-xs font-semibold text-chrome-neutral-300">
          {viewStatText}
        </span>
      )}

      {short.linkedVideoId && (
        <button
          type="button"
          onClick={() => {
            prefetchStreamInfo(short.linkedVideoId!);
            navigate(`/watch/${short.linkedVideoId}`);
          }}
          className="inline-flex w-fit max-w-full items-center gap-2 rounded-full bg-chrome-black/60 px-3 py-1.5 text-xs font-semibold text-chrome-neutral-200 transition-colors duration-200 ease-out hover:bg-chrome-black/80 hover:text-chrome-white"
        >
          <Play className="h-3.5 w-3.5 shrink-0" fill="currentColor" />
          <span className="max-w-[220px] truncate lg:max-w-[240px]">
            {short.linkedVideoTitle || getString("shorts_linked_video")}
          </span>
        </button>
      )}

      <div className="inline-flex w-fit items-center gap-2 rounded-full bg-chrome-black/60 px-3 py-1.5 text-xs text-chrome-neutral-300">
        <Music2 className="h-3.5 w-3.5 shrink-0" />
        <span className="max-w-[220px] truncate lg:max-w-[240px]">
          {getString("ios_short_original_audio", channelName)}
        </span>
      </div>
    </div>
  );
}
