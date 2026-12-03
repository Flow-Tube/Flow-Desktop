import { useEffect, useRef, useState } from "react";

import type { SkipMark } from "../../../lib/api/titles";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { formatPlayerTime } from "../../../lib/titles/playerTime";
import { MARK_COLOR_CATEGORY, markAt, markSpans } from "../../../lib/titles/skipMarks";
import { useSettingsStore } from "../../../store/useSettingsStore";

const MARK_LABEL: Record<SkipMark["kind"], StringKey> = { intro: "titles_mark_intro", recap: "titles_mark_recap", credits: "titles_mark_credits" };

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

/** Where on the bar a pointer is, in pixels from its start and in seconds. */
function positionAt(track: HTMLDivElement | null, clientX: number, duration: number) {
  const rect = track?.getBoundingClientRect();
  if (!rect || duration <= 0) return null;
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  return { x: ratio * rect.width, time: ratio * duration };
}

interface TitleSeekBarProps {
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  /** The unplayed track's backing, from the controls shade setting. */
  trackClass: string;
  /** Intro, recap and credits, drawn in the SponsorBlock colours the viewer picked. */
  marks: SkipMark[];
  onSeek: (time: number) => void;
  onScrubbing: (scrubbing: boolean) => void;
}

/** The YouTube player's seek bar without chapters: buffered, played, skip marks, hover time. */
export function TitleSeekBar({ currentTime, duration, bufferedEnd, trackClass, marks, onSeek, onScrubbing }: TitleSeekBarProps) {
  const colors = useSettingsStore((s) => s.sponsorBlockColors);
  const track = useRef<HTMLDivElement>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null);

  const timeAt = (clientX: number) => positionAt(track.current, clientX, duration);

  useEffect(() => {
    if (!scrubbing) return;
    const timeAt = (clientX: number) => positionAt(track.current, clientX, duration);
    const move = (event: PointerEvent) => {
      const at = timeAt(event.clientX);
      if (!at) return;
      setHover(at);
      onSeek(at.time);
    };
    const up = () => {
      setScrubbing(false);
      setHover(null);
      onScrubbing(false);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
    };
  }, [scrubbing, duration, onSeek, onScrubbing]);

  const durationMs = duration * 1000;
  const hoverMark = hover ? markAt(marks, hover.time * 1000, durationMs) : null;
  const pct = (value: number) => `${duration > 0 ? Math.min(100, Math.max(0, (value / duration) * 100)) : 0}%`;
  return (
    <div
      ref={track}
      role="slider"
      tabIndex={-1}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(currentTime)}
      className="group/seekbar relative flex h-6 cursor-pointer items-center"
      onPointerMove={(event) => setHover(timeAt(event.clientX))}
      onPointerLeave={() => {
        if (!scrubbing) setHover(null);
      }}
      onPointerDown={(event) => {
        const at = timeAt(event.clientX);
        if (!at) return;
        setScrubbing(true);
        onScrubbing(true);
        onSeek(at.time);
      }}
    >
      <div className={cx("relative h-[5px] w-full overflow-hidden rounded-full transition-[height] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-hover/seekbar:h-[10px]", trackClass)}>
        <div className="absolute inset-y-0 left-0 rounded-full bg-chrome-white/40" style={{ width: pct(bufferedEnd) }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: pct(currentTime) }} />
        {/* Above the played fill, so a mark stays visible once playback has passed it. */}
        {markSpans(marks, durationMs).map(({ mark, left, width }) => (
          <div
            key={`${mark.kind}:${mark.startMs}`}
            className="pointer-events-none absolute inset-y-0 opacity-80"
            style={{ left: `${left}%`, width: `${width}%`, backgroundColor: colors[MARK_COLOR_CATEGORY[mark.kind]] }}
          />
        ))}
      </div>
      <div
        className={cx(
          "pointer-events-none absolute top-1/2 z-40 -translate-x-1/2 -translate-y-1/2 transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
          scrubbing ? "scale-100" : "scale-0 group-hover/seekbar:scale-100",
        )}
        style={{ left: pct(currentTime) }}
      >
        <div className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/20" />
        <div className="relative h-3.5 w-3.5 rounded-full border-[3px] border-primary bg-chrome-white" />
      </div>
      {hover ? (
        <div
          className="pointer-events-none absolute bottom-8 z-50 -translate-x-1/2 rounded-2xl border border-chrome-white/10 bg-chrome-black/80 px-2 py-1 text-[12px] font-medium tabular-nums text-chrome-white"
          style={{ left: hover.x }}
        >
          {hoverMark ? (
            <span className="flex items-center gap-1.5 text-[11px] text-chrome-zinc-200">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colors[MARK_COLOR_CATEGORY[hoverMark.kind]] }} />
              {getString(MARK_LABEL[hoverMark.kind])}
            </span>
          ) : null}
          {formatPlayerTime(hover.time)}
        </div>
      ) : null}
    </div>
  );
}
