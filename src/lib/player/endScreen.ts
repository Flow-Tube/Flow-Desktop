import type { VideoFit } from "../../store/usePlayerStore";
import type { EndScreenElement } from "../../types/video";
import { zoomFrame } from "./videoZoom";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The cards on screen at `timeMs`: each has its own window, usually the last 20 s. */
export function visibleEndScreenElements(elements: readonly EndScreenElement[], timeMs: number): EndScreenElement[] {
  return elements.filter((element) => timeMs >= element.startMs && timeMs < element.endMs);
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
