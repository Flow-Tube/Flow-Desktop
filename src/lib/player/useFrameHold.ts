import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";

import { IS_LINUX_RUNTIME } from "../platform";

/**
 * On WebKitGTK the video paints nothing for a moment after a seek or a speed change (#696): the
 * pipeline flush drops the frame on screen before the next one is decoded, and the player's black
 * background shows through. A copy of the last frame on a canvas above the video covers that gap.
 * WebView2 and WKWebView keep their last frame, so the hold runs on Linux only.
 */

export type FrameHoldChange = { kind: "seek"; target: number } | { kind: "rate" };

/**
 * How a change's hold ended: a new frame came up, none came in time, there was no hold to keep
 * (another platform, or the video can't report frames), or the player dropped it for a new video.
 */
export type FrameHoldEnd = "frame" | "timeout" | "none" | "released";
/** Told how a hold ended and, for a frame or a timeout, how long the video showed nothing new. */
export type FrameHoldEndHandler = (end: FrameHoldEnd, gapMs: number | null) => void;

type FrameCallbackVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: (now: number, metadata: { mediaTime: number }) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

/** A slow seek shows the buffering spinner; a speed change takes up to 1.5 s on some Linux GPUs (#889). */
const HOLD_TIMEOUT_MS: Record<FrameHoldChange["kind"], number> = { seek: 1500, rate: 3000 };
/** A frame this close to the seek target belongs to the new position. */
const SEEK_TARGET_TOLERANCE_SECONDS = 1;

/**
 * The canvas keeps the video's shape, so the fit class lays it out exactly like the video, but holds no
 * more pixels than the video has or than the screen area it covers. Cover fit crops one side, so the
 * larger of the two scales keeps that side sharp.
 */
export function heldFrameSize(
  videoWidth: number,
  videoHeight: number,
  boxWidth: number,
  boxHeight: number,
  pixelRatio: number,
): { width: number; height: number } | null {
  if (!(videoWidth > 0 && videoHeight > 0 && boxWidth > 0 && boxHeight > 0)) return null;
  const scale = Math.min(1, Math.max((boxWidth * pixelRatio) / videoWidth, (boxHeight * pixelRatio) / videoHeight));
  return { width: Math.max(1, Math.round(videoWidth * scale)), height: Math.max(1, Math.round(videoHeight * scale)) };
}

/**
 * Whether a newly presented frame shows the state after the change. After a speed change WebKitGTK
 * still presents one frame from before the flush (4 to 13 ms after the write in the lab), so the hold
 * waits for the second one.
 */
export function frameEndsHold(
  change: FrameHoldChange,
  mediaTime: number,
  framesSinceChange: number,
  seeked: boolean,
): boolean {
  if (change.kind === "seek") return seeked && Math.abs(mediaTime - change.target) <= SEEK_TARGET_TOLERANCE_SECONDS;
  return framesSinceChange >= 2;
}

export interface FrameHold {
  enabled: boolean;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /**
   * Shows the frame on screen, runs `write` (the seek or rate change), and lets go once a new frame
   * is up. `onEnd` runs once when the hold ends; a later change during the hold carries it to its own end.
   */
  around: (change: FrameHoldChange, write: () => void, onEnd?: FrameHoldEndHandler) => void;
  release: () => void;
}

export function useFrameHold(videoRef: RefObject<HTMLVideoElement | null>, enabled = IS_LINUX_RUNTIME): FrameHold {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const watchRef = useRef<{ stop: () => void; onEnd?: FrameHoldEndHandler } | null>(null);
  const holdingRef = useRef(false);

  const hide = useCallback(() => {
    holdingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.hidden = true;
    // A hidden canvas still keeps its pixels; dropping them frees up to a 4K frame between holds.
    canvas.width = 0;
  }, []);

  const release = useCallback(() => {
    const watch = watchRef.current;
    watchRef.current = null;
    watch?.stop();
    hide();
    watch?.onEnd?.("released", null);
  }, [hide]);

  const show = useCallback((video: FrameCallbackVideo, canvas: HTMLCanvasElement): boolean => {
    if (video.readyState < 2 || typeof video.requestVideoFrameCallback !== "function") return false;
    const size = heldFrameSize(
      video.videoWidth,
      video.videoHeight,
      video.clientWidth,
      video.clientHeight,
      window.devicePixelRatio || 1,
    );
    if (!size) return false;
    try {
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) return false;
      context.drawImage(video, 0, 0, size.width, size.height);
    } catch {
      return false;
    }
    // Zoom transforms the video element directly; the held frame has to sit where the video was.
    canvas.style.transform = video.style.transform;
    canvas.hidden = false;
    holdingRef.current = true;
    return true;
  }, []);

  const watch = useCallback(
    (video: FrameCallbackVideo, change: FrameHoldChange, onEnd?: FrameHoldEndHandler) => {
      const previous = watchRef.current;
      previous?.stop();
      // The change this one replaces still hears when the frame it waited for is up.
      const ends = [previous?.onEnd, onEnd].filter((handler): handler is FrameHoldEndHandler => !!handler);
      const ended: FrameHoldEndHandler | undefined = ends.length
        ? (end, gapMs) => ends.forEach((handler) => handler(end, gapMs))
        : undefined;
      const startedAt = performance.now();
      let frames = 0;
      let seeked = change.kind !== "seek";
      let handle: number | null = null;
      const finish = (end: "frame" | "timeout") => {
        if (watchRef.current !== current) return;
        watchRef.current = null;
        current.stop();
        hide();
        ended?.(end, Math.round(performance.now() - startedAt));
      };
      const onSeeked = () => {
        seeked = true;
      };
      const onFrame = (_now: number, metadata: { mediaTime: number }) => {
        frames += 1;
        if (frameEndsHold(change, metadata.mediaTime, frames, seeked)) finish("frame");
        else handle = video.requestVideoFrameCallback!(onFrame);
      };
      const timer = window.setTimeout(() => finish("timeout"), HOLD_TIMEOUT_MS[change.kind]);
      if (change.kind === "seek") video.addEventListener("seeked", onSeeked);
      handle = video.requestVideoFrameCallback!(onFrame);
      const current = {
        stop: () => {
          window.clearTimeout(timer);
          video.removeEventListener("seeked", onSeeked);
          if (handle !== null) video.cancelVideoFrameCallback?.(handle);
        },
        onEnd: ended,
      };
      watchRef.current = current;
    },
    [hide],
  );

  const around = useCallback(
    (change: FrameHoldChange, write: () => void, onEnd?: FrameHoldEndHandler) => {
      const video = videoRef.current as FrameCallbackVideo | null;
      const canvas = canvasRef.current;
      // A change during a hold keeps the frame already up: the video may show nothing by now.
      const holding = enabled && video && canvas && (holdingRef.current || show(video, canvas));
      write();
      if (holding) watch(video, change, onEnd);
      else onEnd?.("none", null);
    },
    [enabled, show, videoRef, watch],
  );

  useEffect(() => release, [release]);

  return useMemo(() => ({ enabled, canvasRef, around, release }), [enabled, around, release]);
}
