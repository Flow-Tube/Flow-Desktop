import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Loader2 } from "lucide-react";

import { musicAudioEngine } from "../../../../lib/audio/musicAudioEngine";
import { getString } from "../../../../lib/i18n/index";
import { formatTime } from "../../../../lib/musicFormat";
import { useControlledDevice } from "../../../../lib/live/usePlayOn";
import { positionOf } from "../../../../lib/live/position";
import { useMusicPlayerStore } from "../../../../store/useMusicPlayerStore";
import { HapticButton } from "../../HapticButton";
import { BackwardGlyph, ForwardGlyph, PauseGlyph, PlayGlyph } from "./TransportGlyphs";

const KEY_SEEK_SECONDS = 5;

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

/** What the controls show: the song here, or what the device controlled from here plays. */
function useShownPlayback() {
  const device = useControlledDevice();
  const here = {
    progress: useMusicPlayerStore((s) => s.progress),
    duration: useMusicPlayerStore((s) => s.duration),
    isPlaying: useMusicPlayerStore((s) => s.isPlaying),
  };
  const [nowMs, setNowMs] = useState(() => Date.now());
  const moves = device?.now.state === "playing";
  useEffect(() => {
    if (!device) return;
    setNowMs(Date.now());
    if (!moves) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [device, moves]);
  if (!device) return { ...here, remote: false };
  return { progress: positionOf(device, nowMs) / 1000, duration: device.now.dur / 1000, isPlaying: moves, remote: true };
}

/**
 * The song's timeline as on the iPhone's own players: a plain bar that thickens under the finger.
 * A drag moves from where the song is, wherever on the bar it starts, and seeks once on release.
 */
function Timeline() {
  const { progress, duration, isPlaying, remote } = useShownPlayback();
  const seek = useMusicPlayerStore((s) => s.seek);
  const barRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const grab = useRef<{ x: number; from: number } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const seconds = clamp(preview ?? progress, duration);

  // Between the store's updates, about one a second, the bar follows the audio clock.
  useEffect(() => {
    if (remote || !isPlaying || preview !== null || duration <= 0) return;
    let frame = requestAnimationFrame(function follow() {
      if (fillRef.current) {
        fillRef.current.style.width = `${(clamp(musicAudioEngine.getCurrentTime(), duration) / duration) * 100}%`;
      }
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [remote, isPlaying, preview, duration]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grab.current = { x: event.clientX, from: clamp(progress, duration) };
    setPreview(grab.current.from);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const width = barRef.current?.offsetWidth ?? 0;
    if (!grab.current || width === 0) return;
    setPreview(clamp(grab.current.from + ((event.clientX - grab.current.x) / width) * duration, duration));
  };
  const release = (commit: boolean) => {
    if (!grab.current) return;
    if (commit && preview !== null && preview !== grab.current.from) seek(preview);
    grab.current = null;
    setPreview(null);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? KEY_SEEK_SECONDS : event.key === "ArrowLeft" ? -KEY_SEEK_SECONDS : 0;
    if (step === 0) return;
    event.preventDefault();
    seek(clamp(progress + step, duration));
  };

  const dragging = preview !== null;
  return (
    <div dir="ltr">
      <div
        ref={barRef}
        role="slider"
        tabIndex={0}
        aria-label={getString("music_seek")}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(seconds)}
        aria-valuetext={formatTime(seconds)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => release(true)}
        onPointerCancel={() => release(false)}
        onKeyDown={onKeyDown}
        className="-my-2 flex h-8 touch-none items-center outline-none"
      >
        <div
          className={`w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--player-ink)_24%,transparent)] transition-[height] duration-200 ease-out ${
            dragging ? "h-3" : "h-[7px]"
          }`}
        >
          <div
            ref={fillRef}
            className="h-full bg-[color-mix(in_srgb,var(--player-ink)_92%,transparent)]"
            style={{ width: `${duration > 0 ? (seconds / duration) * 100 : 0}%` }}
          />
        </div>
      </div>
      <div
        className={`mt-1.5 flex justify-between text-xs font-medium tabular-nums ${
          dragging ? "text-[var(--player-ink)]" : "text-[color-mix(in_srgb,var(--player-ink)_66%,transparent)]"
        }`}
      >
        <span>{formatTime(seconds)}</span>
        <span>{`-${formatTime(Math.max(0, duration - seconds))}`}</span>
      </div>
    </div>
  );
}

/** The timeline with previous, play/pause and next; `compact` under the lyrics and the queue. */
export function PlaybackControls({ compact = false }: { compact?: boolean }) {
  const { isPlaying, remote } = useShownPlayback();
  const loading = useMusicPlayerStore((s) => s.isBuffering || s.loadingStreamId !== null) && !remote;
  const { togglePlay, next, previous } = useMusicPlayerStore.getState();
  const skip = compact ? "h-9 w-9" : "h-11 w-11";
  const play = compact ? "h-10 w-10" : "h-[52px] w-[52px]";
  const button = "grid h-16 w-16 place-items-center rounded-full text-[var(--player-ink)]";

  return (
    <div data-sheet-drag-ignore className="w-full">
      <Timeline />
      <div dir="ltr" className={`flex items-center justify-center gap-8 ${compact ? "my-1" : "my-4"}`}>
        <HapticButton onClick={previous} aria-label={getString("music_previous")} className={button}>
          <BackwardGlyph className={skip} />
        </HapticButton>
        <HapticButton onClick={togglePlay} aria-label={getString(isPlaying ? "music_pause" : "music_play")} className={button}>
          {loading ? <Loader2 className="h-9 w-9 animate-spin" /> : isPlaying ? <PauseGlyph className={play} /> : <PlayGlyph className={play} />}
        </HapticButton>
        <HapticButton onClick={next} aria-label={getString("music_next")} className={button}>
          <ForwardGlyph className={skip} />
        </HapticButton>
      </div>
    </div>
  );
}
