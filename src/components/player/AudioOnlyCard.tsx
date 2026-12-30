import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { ChevronDown, Loader2, MonitorPlay, Moon, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, X } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { formatTime } from "../../lib/musicFormat";
import { useProxiedImageUrl } from "../../lib/useProxiedImageUrl";
import { useProxyImageSrc } from "../../lib/useImageProxy";
import { useSleepTimerStatus } from "../../lib/useSleepTimerStatus";
import { useVideoChapters } from "../../lib/useVideoChapters";
import { useAudioOnlyVideoStore, type ResolvedVideoTarget } from "../../store/useAudioOnlyVideoStore";
import type { VideoChapter } from "../../types/video";
import { SleepTimerPanel } from "../sleep/SleepTimerPanel";
import { MediaScrubber } from "../ui/MediaScrubber";
import { SegmentedControl } from "../ui/SegmentedControl";
import { Select } from "../ui/Select";

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
/** The same steps as the widget and Siri. */
const BACK_SECONDS = 15;
const FORWARD_SECONDS = 30;
const CLOSE_DRAG_PX = 90;

const ROUND =
  "grid h-12 w-12 shrink-0 place-items-center rounded-full text-chrome-neutral-100 transition-transform duration-200 ease-out active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-35";

const HEADER_PILL =
  "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-outline-soft bg-surface-container-high/70 text-chrome-neutral-100 backdrop-blur-xl transition-transform duration-200 ease-out active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

type Pane = "queue" | "chapters";

/** What is listened to, over the page: the place in it, speed, sleep timer, chapters and the queue. */
export function AudioOnlyCard({ onClose }: { onClose: () => void }) {
  const video = useAudioOnlyVideoStore((state) => state.video);
  const returnToVideo = useAudioOnlyVideoStore((state) => state.returnToVideo);
  const chapters = useVideoChapters(video?.videoId ?? null);
  const art = useProxiedImageUrl(video?.thumbnailUrl ?? null);
  const [pane, setPane] = useState<Pane>("queue");
  const [sleepOpen, setSleepOpen] = useState(false);
  const shownPane: Pane = chapters.length > 0 ? pane : "queue";
  const drag = useDragToClose(onClose);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!video) return null;
  return createPortal(
    <motion.div
      data-flow-overlay="true"
      role="dialog"
      aria-modal="true"
      aria-label={video.title}
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      exit={{ y: "100%" }}
      transition={{ type: "spring", damping: 36, stiffness: 360 }}
      className="fixed inset-0 z-[135] flex h-dvh w-full flex-col overflow-hidden bg-surface-container"
    >
      {art && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <img src={art} alt="" className="h-full w-full scale-125 object-cover opacity-30 blur-3xl saturate-150" />
          <div className="absolute inset-0 bg-gradient-to-b from-surface-container/55 via-surface-container/80 to-surface-container" />
        </div>
      )}

      <header
        {...drag}
        className="relative z-10 shrink-0 touch-none px-5 pb-2 pt-[max(env(safe-area-inset-top,0px),0.75rem)]"
      >
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-chrome-neutral-400/50" />
        <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-3">
          <button type="button" aria-label={getString("close")} onClick={onClose} className={HEADER_PILL}>
            <ChevronDown size={22} />
          </button>
          <div className="min-w-0 text-center">
            <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-chrome-neutral-400">
              {getString("ios_audio_only")}
            </p>
            <p dir="auto" className="truncate text-sm font-semibold text-chrome-neutral-100">
              {video.channelName}
            </p>
          </div>
          <button
            type="button"
            aria-label={getString("ios_audio_only_show_video")}
            onClick={() => {
              onClose();
              returnToVideo();
            }}
            className={HEADER_PILL}
          >
            <MonitorPlay size={20} />
          </button>
        </div>
      </header>

      <div className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-[max(1.75rem,env(safe-area-inset-bottom,0px))]">
        <div className="flex flex-col items-center pt-3">
          {art && (
            <img
              src={art}
              alt=""
              className={
                video.isShort
                  ? "aspect-[9/16] max-h-60 rounded-2xl object-cover shadow-2xl ring-1 ring-white/10"
                  : "aspect-video w-full max-w-md rounded-2xl object-cover shadow-2xl ring-1 ring-white/10"
              }
            />
          )}
          <div className="mt-5 w-full text-start">
            <p dir="auto" className="line-clamp-2 text-lg font-bold leading-snug text-chrome-neutral-100">
              {video.title}
            </p>
            <p dir="auto" className="mt-1 truncate text-sm text-chrome-neutral-400">
              {video.channelName}
            </p>
          </div>
        </div>
        <Position chapters={chapters} />
        <Transport />
        <Extras sleepOpen={sleepOpen} onToggleSleep={() => setSleepOpen((open) => !open)} />
        {sleepOpen && (
          <div className="mt-3 rounded-2xl border border-outline-soft bg-surface-container-high/70 py-2 backdrop-blur-xl">
            <SleepTimerPanel tone="video" onDone={() => setSleepOpen(false)} />
          </div>
        )}
        {chapters.length > 0 && (
          <div className="mt-6">
            <SegmentedControl
              stretch
              label={getString("ios_audio_only")}
              value={shownPane}
              onChange={setPane}
              options={[
                { value: "queue", label: getString("queue_title") },
                { value: "chapters", label: getString("watch_tab_chapters") },
              ]}
            />
          </div>
        )}
        {shownPane === "chapters" ? <ChapterList chapters={chapters} /> : <Queue />}
      </div>
    </motion.div>,
    document.body,
  );
}

/** The top of the card pulled down closes it. */
function useDragToClose(onClose: () => void) {
  const startY = useRef<number | null>(null);
  return {
    onPointerDown: (event: PointerEvent) => {
      startY.current = event.clientY;
    },
    onPointerUp: (event: PointerEvent) => {
      if (startY.current !== null && event.clientY - startY.current > CLOSE_DRAG_PX) onClose();
      startY.current = null;
    },
    onPointerCancel: () => {
      startY.current = null;
    },
  };
}

const chapterAt = (chapters: VideoChapter[], time: number) =>
  chapters.findIndex((chapter) => time >= chapter.startSeconds && time < chapter.endSeconds);

function Position({ chapters }: { chapters: VideoChapter[] }) {
  const time = useAudioOnlyVideoStore((state) => state.time);
  const duration = useAudioOnlyVideoStore((state) => state.duration);
  const seek = useAudioOnlyVideoStore((state) => state.seek);
  const isLive = useAudioOnlyVideoStore((state) => !state.isLoading && state.duration <= 0);
  const [scrubRatio, setScrubRatio] = useState<number | null>(null);
  const shownTime = scrubRatio !== null && duration > 0 ? scrubRatio * duration : time;
  const chapter = chapters[chapterAt(chapters, shownTime)];
  return (
    <div className="pt-4">
      {chapter && <p dir="auto" className="truncate pb-1 text-xs font-medium text-chrome-neutral-300">{chapter.title}</p>}
      {duration > 0 ? (
        <MediaScrubber progress={time} duration={duration} onSeek={seek} onHover={setScrubRatio} size="lg" showTimes ariaLabel={getString("music_seek")} />
      ) : (
        isLive && <p className="py-2 text-center text-xs font-semibold text-chrome-neutral-100">{getString("live_badge")}</p>
      )}
    </div>
  );
}

function Transport() {
  const isPlaying = useAudioOnlyVideoStore((state) => state.isPlaying);
  const isLoading = useAudioOnlyVideoStore((state) => state.isLoading);
  const hasNext = useAudioOnlyVideoStore((state) => state.queueIndex < state.queue.length - 1 || state.upNext !== null);
  const { togglePlayPause, next, previous, seek } = useAudioOnlyVideoStore.getState();
  const skip = (seconds: number) => seek(useAudioOnlyVideoStore.getState().time + seconds);
  return (
    <div dir="ltr" className="flex items-center justify-between pt-3">
      <button type="button" aria-label={getString("previous")} onClick={() => void previous()} className={ROUND}>
        <SkipBack size={24} fill="currentColor" />
      </button>
      <SkipButton label={getString("ios_audio_back", BACK_SECONDS)} seconds={BACK_SECONDS} onClick={() => skip(-BACK_SECONDS)}>
        <RotateCcw size={30} strokeWidth={1.7} />
      </SkipButton>
      <button
        type="button"
        aria-label={getString(isPlaying ? "pause" : "play")}
        onClick={togglePlayPause}
        disabled={isLoading}
        className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-primary text-[var(--color-on-primary)] transition-transform duration-200 ease-out active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {isLoading ? (
          <Loader2 size={28} className="animate-spin" />
        ) : isPlaying ? (
          <Pause size={28} fill="currentColor" />
        ) : (
          <Play size={28} fill="currentColor" className="translate-x-px" />
        )}
      </button>
      <SkipButton label={getString("ios_audio_forward", FORWARD_SECONDS)} seconds={FORWARD_SECONDS} onClick={() => skip(FORWARD_SECONDS)}>
        <RotateCw size={30} strokeWidth={1.7} />
      </SkipButton>
      <button type="button" aria-label={getString("next")} onClick={() => void next()} disabled={!hasNext} className={ROUND}>
        <SkipForward size={24} fill="currentColor" />
      </button>
    </div>
  );
}

function SkipButton({ label, seconds, onClick, children }: { label: string; seconds: number; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className={`relative ${ROUND}`}>
      {children}
      <span aria-hidden="true" className="absolute inset-0 grid place-items-center pt-0.5 text-[9px] font-bold tabular-nums">{seconds}</span>
    </button>
  );
}

function Extras({ sleepOpen, onToggleSleep }: { sleepOpen: boolean; onToggleSleep: () => void }) {
  const rate = useAudioOnlyVideoStore((state) => state.rate);
  const setRate = useAudioOnlyVideoStore((state) => state.setRate);
  const sleep = useSleepTimerStatus();
  // A speed set in the video player can be one that is not on the list.
  const rates = [...new Set([...RATES, rate])].sort((a, b) => a - b);
  return (
    <div className="flex items-center justify-between gap-3 pt-4">
      <Select
        value={String(rate)}
        onChange={(value) => setRate(Number(value))}
        options={rates.map((value) => ({ value: String(value), label: `${value}×` }))}
      />
      <button
        type="button"
        aria-expanded={sleepOpen}
        onClick={onToggleSleep}
        className={`flex h-10 items-center gap-2 rounded-full border border-outline-soft px-4 text-sm font-medium backdrop-blur-xl ${
          sleep.mode === "off"
            ? "bg-surface-container-high/70 text-chrome-neutral-100"
            : "bg-primary/25 text-chrome-neutral-100"
        }`}
      >
        <Moon size={17} />
        <span className="tabular-nums">{sleep.mode === "off" ? getString("sleep_timer") : sleep.label}</span>
      </button>
    </div>
  );
}

function ChapterList({ chapters }: { chapters: VideoChapter[] }) {
  const active = useAudioOnlyVideoStore((state) => chapterAt(chapters, state.time));
  const seek = useAudioOnlyVideoStore((state) => state.seek);
  return (
    <ul className="pt-2">
      {chapters.map((chapter, index) => (
        <li key={chapter.startSeconds}>
          <button
            type="button"
            aria-current={index === active || undefined}
            onClick={() => seek(chapter.startSeconds)}
            className="flex w-full items-center gap-3 py-3 text-start"
          >
            <span className={`w-14 shrink-0 text-xs font-semibold tabular-nums ${index === active ? "text-primary" : "text-chrome-neutral-400"}`}>
              {formatTime(chapter.startSeconds)}
            </span>
            <span dir="auto" className={`min-w-0 flex-1 text-sm ${index === active ? "font-semibold text-chrome-neutral-100" : "text-chrome-neutral-200"}`}>
              {chapter.title}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Queue() {
  const queue = useAudioOnlyVideoStore((state) => state.queue);
  const queueIndex = useAudioOnlyVideoStore((state) => state.queueIndex);
  const upNext = useAudioOnlyVideoStore((state) => state.upNext);
  const { playQueueItem, removeFromQueue, next } = useAudioOnlyVideoStore.getState();
  const upcoming = queue.slice(queueIndex + 1);
  return (
    <div className="pt-4">
      <p className="text-sm font-semibold text-chrome-neutral-300">{getString("player_up_next")}</p>
      {upcoming.length === 0 && !upNext && <p className="py-4 text-sm text-chrome-neutral-400">{getString("ios_audio_queue_empty")}</p>}
      <ul>
        {upcoming.map((item, offset) => (
          <QueueRow
            key={item.videoId}
            item={item}
            onPlay={() => void playQueueItem(queueIndex + 1 + offset)}
            onRemove={() => removeFromQueue(item.videoId)}
          />
        ))}
        {upcoming.length === 0 && upNext && <QueueRow item={upNext} note={getString("ios_audio_autoplay")} onPlay={() => void next()} />}
      </ul>
    </div>
  );
}

function QueueRow({ item, note, onPlay, onRemove }: { item: ResolvedVideoTarget; note?: string; onPlay: () => void; onRemove?: () => void }) {
  const toSrc = useProxyImageSrc();
  return (
    <li className="flex items-center gap-2 py-2">
      <button type="button" onClick={onPlay} className="flex min-w-0 flex-1 items-center gap-3 text-start">
        {item.thumbnailUrl && <img src={toSrc(item.thumbnailUrl)} alt="" loading="lazy" className="aspect-video w-24 shrink-0 rounded-lg object-cover" />}
        <span className="min-w-0">
          <span dir="auto" className="line-clamp-2 text-sm font-medium leading-snug text-chrome-neutral-100">{item.title}</span>
          <span dir="auto" className="mt-0.5 block truncate text-xs text-chrome-neutral-400">{[note, item.channelName].filter(Boolean).join(" · ")}</span>
        </span>
      </button>
      {onRemove && (
        <button type="button" aria-label={getString("remove")} onClick={onRemove} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-chrome-neutral-400">
          <X size={18} />
        </button>
      )}
    </li>
  );
}
