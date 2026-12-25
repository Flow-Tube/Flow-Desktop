import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

import { useFineScrubStore } from "../../lib/fineScrub";
import { getString } from "../../lib/i18n/index";
import { proxiedImage } from "../../lib/imageProxy";
import { hapticTick } from "../../lib/iosDevice";
import { formatTime } from "../../lib/musicFormat";
import { paintStoryboardTile, storyboardTileHeight } from "../../lib/seekPreview";
import { useImageProxyStore } from "../../store/useImageProxyStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import type { StoryboardLevel } from "../../types/video";

const FRAME_WIDTH = 72;
const FRAME_STEP = FRAME_WIDTH + 4;
/** Frames kept beside the ones in view, so a slow scroll never shows an empty one. */
const SPARE_FRAMES = 3;
/** A scroll moves every frame; the video follows at a pace it can show. */
const SEEK_EVERY_MS = 120;
const CLOSE_PULL_PX = 60;
const TOUCHES = ["touchstart", "touchmove", "touchend", "pointerdown", "pointermove", "pointerup", "mousedown", "mousemove", "mouseup", "click"] as const;

interface FineScrubStripProps {
  player: RefObject<HTMLElement | null>;
  level: StoryboardLevel | null;
  duration: number;
  seekTo: (seconds: number) => void;
}

/**
 * Fine scrubbing, as on Flow for Android: a pull up from the seek bar pauses the video and opens a strip
 * with one frame per storyboard interval, which seeks as it scrolls. The close button, a pull down or
 * pressing play closes it.
 */
export function FineScrubStrip(props: FineScrubStripProps) {
  const session = useFineScrubStore((state) => state.session);
  const videoId = usePlayerStore((state) => state.currentVideo?.id);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const close = useFineScrubStore((state) => state.close);
  useEffect(() => close, [close, videoId]);
  useEffect(() => {
    if (isPlaying) close();
  }, [close, isPlaying]);
  const host = props.player.current;
  if (!session || !props.level || !host || !(props.duration > 0)) return null;
  return createPortal(<Strip {...props} level={props.level} session={session} />, host);
}

function Strip({ level, duration, seekTo, session }: FineScrubStripProps & {
  level: StoryboardLevel;
  session: { startSeconds: number; wasPlaying: boolean };
}) {
  const proxyBase = useImageProxyStore((state) => state.base);
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [seconds, setSeconds] = useState(Math.floor(session.startSeconds));
  const [first, setFirst] = useState(0);
  const [width, setWidth] = useState(0);
  const interval = Math.max(0.001, level.intervalMs / 1000);
  const count = Math.max(1, Math.ceil(duration / interval));
  const shown = Math.ceil(width / FRAME_STEP) + 2 * SPARE_FRAMES;

  const close = useCallback(() => {
    useFineScrubStore.getState().close();
    if (session.wasPlaying) usePlayerStore.getState().setIsPlaying(true);
  }, [session]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    setWidth(element.clientWidth);
    element.scrollLeft = (session.startSeconds / interval) * FRAME_STEP;
    hapticTick();
  }, [session, interval]);

  // The player's own gestures (brightness, volume, minimize) listen on the box this lies in.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let startY = 0;
    const keep = (event: Event) => {
      event.stopPropagation();
      // React listens further up, so the button's click is taken here.
      if (event.type === "click" && event.target instanceof Element && event.target.closest("button")) close();
      if (!(event instanceof TouchEvent)) return;
      const touch = event.changedTouches[0];
      if (!touch) return;
      if (event.type === "touchstart") startY = touch.clientY;
      if (event.type === "touchend" && touch.clientY - startY > CLOSE_PULL_PX) close();
    };
    for (const type of TOUCHES) element.addEventListener(type, keep);
    return () => {
      for (const type of TOUCHES) element.removeEventListener(type, keep);
    };
  }, [close]);

  const seek = useRef({ at: 0, timer: 0 });
  useEffect(() => {
    const pending = seek.current;
    return () => window.clearTimeout(pending.timer);
  }, []);
  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    const frames = element.scrollLeft / FRAME_STEP;
    const target = Math.min(duration, Math.max(0, frames * interval));
    setSeconds(Math.floor(target));
    setFirst(Math.max(0, Math.floor(frames - width / 2 / FRAME_STEP) - SPARE_FRAMES));
    window.clearTimeout(seek.current.timer);
    seek.current.timer = window.setTimeout(() => {
      seek.current.at = Date.now();
      seekTo(target);
    }, Math.max(0, seek.current.at + SEEK_EVERY_MS - Date.now()));
  };

  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
  const height = storyboardTileHeight(level, FRAME_WIDTH);
  return (
    <div
      ref={root}
      data-drag-ignore="true"
      onMouseDown={stop}
      onMouseMove={stop}
      onMouseUp={stop}
      onPointerDown={stop}
      onPointerMove={stop}
      onPointerUp={stop}
      onTouchStart={stop}
      onTouchMove={stop}
      onTouchEnd={stop}
      onClick={stop}
      className="absolute inset-x-3 top-1/2 z-[60] -translate-y-1/2 overflow-hidden rounded-2xl bg-chrome-black/80 pb-3 text-chrome-white"
    >
      <div className="relative grid h-11 place-items-center">
        <span className="text-base font-semibold tabular-nums">{formatTime(seconds)}</span>
        <button
          type="button"
          aria-label={getString("close")}
          onClick={(event) => {
            event.stopPropagation();
            close();
          }}
          className="absolute end-1 top-0.5 grid h-10 w-10 place-items-center"
        >
          <X size={20} />
        </button>
      </div>
      <div className="relative">
        <div
          ref={scroller}
          dir="ltr"
          onScroll={onScroll}
          className="overflow-x-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ height }}
        >
          {/* Half a strip of room on both sides, so the first and last frame reach the middle. */}
          <div className="relative h-full" style={{ width: count * FRAME_STEP + width - FRAME_STEP }}>
            {Array.from({ length: Math.min(shown, count - first) }, (_, offset) => first + offset).map((index) => (
              <div
                key={index}
                ref={(tile) => {
                  if (tile) paintStoryboardTile(tile, level, index * interval, (url) => proxiedImage(url, proxyBase), FRAME_WIDTH);
                }}
                className="absolute top-0 rounded-md bg-chrome-white/10 bg-no-repeat"
                style={{ left: width / 2 + index * FRAME_STEP, width: FRAME_WIDTH, height }}
              />
            ))}
          </div>
        </div>
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-primary" />
      </div>
    </div>
  );
}
