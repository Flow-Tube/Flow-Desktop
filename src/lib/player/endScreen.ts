import type { VideoFit } from "../../store/usePlayerStore";
import type { EndScreenElement } from "../../types/video";
import { zoomFrame } from "./videoZoom";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Longer than any gap between two time updates of a playing video. */
const JUMP_MS = 1500;

/**
 * The cards on screen at `timeMs`: each has its own window, usually the last 20 s. A card whose
 * window was jumped over, as SponsorBlock does when it skips an outro, stays where the jump landed.
 */
export function visibleEndScreenElements(
  elements: readonly EndScreenElement[],
  timeMs: number,
  jumpedOver: ReadonlySet<EndScreenElement> = new Set(),
): EndScreenElement[] {
  return elements.filter((element) => timeMs >= element.startMs && (timeMs < element.endMs || jumpedOver.has(element)));
}

/**
 * The cards whose window a jump from `previousMs` to `timeMs` skipped past, added to those already
 * jumped over. Going back before a card's start lets it play out as usual again. The same set comes
 * back when nothing changed.
 */
export function endScreenElementsJumpedOver(
  elements: readonly EndScreenElement[],
  previousMs: number,
  timeMs: number,
  jumpedOver: ReadonlySet<EndScreenElement>,
): ReadonlySet<EndScreenElement> {
  const jumped = timeMs - previousMs > JUMP_MS;
  let next = jumpedOver;
  for (const element of elements) {
    const skipped = jumped && previousMs < element.endMs && timeMs >= element.endMs;
    const back = timeMs < element.startMs;
    if (skipped && !next.has(element)) next = new Set(next).add(element);
    else if (back && next.has(element)) {
      const without = new Set(next);
      without.delete(element);
      next = without;
    }
  }
  return next;
}

/** Where the picture is drawn in a frame of this size under a Resize choice, in the frame's pixels. */
export function pictureBox(frameWidth: number, frameHeight: number, videoWidth: number, videoHeight: number, fit: VideoFit): Box | null {
  if (frameWidth <= 0 || frameHeight <= 0) return null;
  const frame = zoomFrame(frameWidth, frameHeight, videoWidth, videoHeight, fit);
  return {
    left: (frameWidth - frame.pictureWidth) / 2,
    top: (frameHeight - frame.pictureHeight) / 2,
    width: frame.pictureWidth,
    height: frame.pictureHeight,
  };
}

/**
 * A card's box on the picture. YouTube gives its left, top and width as fractions of the picture
 * and its height as the card's own shape, so a 16:9 video card stays 16:9 on any picture.
 */
export function endScreenElementBox(element: EndScreenElement, picture: Box): Box {
  const width = element.width * picture.width;
  return {
    left: picture.left + element.left * picture.width,
    top: picture.top + element.top * picture.height,
    width,
    height: width / element.aspectRatio,
  };
}

/** The channels whose end screens stay hidden. A damaged value reads as none. */
export function parseHiddenChannels(raw: string | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0) : [];
  } catch {
    return [];
  }
}
