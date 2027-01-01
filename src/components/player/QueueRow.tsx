import { useRef, type CSSProperties } from "react";
import { GripHorizontal, Play, Trash2 } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";

import { getString } from "../../lib/i18n/index";
import { FOLLOWED_ROW } from "../../lib/player/useFollowRow";
import { sortableRowStyle } from "../../lib/sortableList";
import { useLocalCover } from "../../lib/localMedia/useLocalCover";
import { useProxyImageSrc } from "../../lib/useImageProxy";
import { useOriginalTitle } from "../../lib/useOriginalTitle";
import { usePlayerStore } from "../../store/usePlayerStore";
import type { VideoSummary } from "../../types/video";
import { PlayingWave } from "../music/PlayingWave";

function formatDuration(seconds?: number | null) {
  if (!seconds || !Number.isFinite(seconds)) return "";
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainingSeconds = total % 60;
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${remainingSeconds
      .toString()
      .padStart(2, "0")}`;
  }
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

interface QueueRowProps {
  video: VideoSummary;
  index: number;
  /** Its place in the queue, or in the playlist; null for a video added to a playlist's queue by hand. */
  number: number | null;
  isCurrent: boolean;
  /** The playing row's colours, taken from its thumbnail. */
  playingStyle?: CSSProperties;
  isManual: boolean;
  /** The playing row can only leave its playlist, not the queue. */
  canRemove: boolean;
  onPlay: (index: number) => void;
  onRemove: (index: number) => void;
}

/** Moves with playback and stands still while paused. */
function PlayingMark() {
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  return <PlayingWave className="text-chrome-white" barClassName={isPlaying ? "" : "[animation-play-state:paused]"} />;
}

export function QueueRow({ video, index, number, isCurrent, playingStyle, isManual, canRemove, onPlay, onRemove }: QueueRowProps) {
  const toSrc = useProxyImageSrc();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: video.id });

  const style = { ...playingStyle, ...sortableRowStyle(transform, transition) };
  const titleRef = useRef<HTMLButtonElement>(null);
  const title = useOriginalTitle(video.id, titleRef) || video.title;
  const thumbnailRef = useRef<HTMLButtonElement>(null);
  const localCover = useLocalCover(video.id, thumbnailRef, true);
  const thumbnailUrl = video.thumbnailUrl || localCover;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(isCurrent ? FOLLOWED_ROW : null)}
      aria-current={isCurrent || undefined}
      className={`group relative flex items-center gap-2 px-3 py-3 transition-colors duration-200 ease-out ${
        isCurrent ? "bg-surface-container-high" : "hover:bg-surface-container-high"
      } ${isDragging ? "opacity-80" : ""}`}
    >
      {isCurrent ? <span aria-hidden="true" className="absolute inset-y-0 start-0 w-1 bg-primary" /> : null}
      <button
        ref={setActivatorNodeRef}
        type="button"
        aria-label={getString("reorder_item", title)}
        className={`group/handle grid h-7 min-w-7 shrink-0 cursor-grab place-items-center rounded-md text-xs tabular-nums transition-colors hover:text-chrome-neutral-100 active:cursor-grabbing ${
          isCurrent ? "font-bold text-primary" : "text-chrome-neutral-500"
        }`}
        {...attributes}
        {...listeners}
      >
        {number !== null ? (
          <span className="group-hover:hidden group-focus-visible/handle:hidden">{number}</span>
        ) : null}
        <GripHorizontal
          size={18}
          strokeWidth={2.5}
          className={number !== null ? "hidden group-hover:block group-focus-visible/handle:block" : ""}
        />
      </button>

      <button
        type="button"
        onClick={() => onPlay(index)}
        ref={thumbnailRef}
        className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-xl bg-surface-container-highest"
        aria-label={getString("queue_play_item", title)}
      >
        {thumbnailUrl ? (
          <img
            src={toSrc(thumbnailUrl)}
            alt=""
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : null}
        <span
          className={`absolute inset-0 grid place-items-center bg-chrome-black/40 transition-opacity ${
            isCurrent ? "" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          {isCurrent ? <PlayingMark /> : <Play className="h-5 w-5 fill-current text-chrome-white" />}
        </span>
        {video.durationSeconds ? (
          <span className="absolute bottom-1 end-1 rounded bg-chrome-black/80 px-1 py-0.5 font-mono text-[10px] text-chrome-white">
            {formatDuration(video.durationSeconds)}
          </span>
        ) : null}
      </button>

      <button
        ref={titleRef}
        type="button"
        onClick={() => onPlay(index)}
        className="min-w-0 flex-1 text-start"
      >
        {isCurrent ? (
          <span className="text-xs font-semibold text-primary">
            {getString("queue_now_playing")}
          </span>
        ) : isManual ? (
          <span className="text-[11px] font-semibold uppercase tracking-widest text-chrome-neutral-400">
            {getString("queue_added_label")}
          </span>
        ) : null}
        <span dir="auto" className="mt-0.5 block line-clamp-2 text-sm font-medium leading-snug text-chrome-neutral-100">
          {title}
        </span>
        <span dir="auto" className="mt-1 block truncate text-xs text-chrome-neutral-500">{video.channelName}</span>
      </button>

      <button
        type="button"
        title={getString(isCurrent ? "queue_remove_from_playlist" : "remove")}
        aria-label={getString(isCurrent ? "queue_remove_from_playlist" : "remove")}
        disabled={!canRemove}
        onClick={() => onRemove(index)}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-chrome-neutral-500 transition-colors hover:bg-chrome-red-950/30 hover:text-chrome-red-400 disabled:opacity-25"
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}
