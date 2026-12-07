import { useEffect, useState } from "react";

import { loadCanvasImage } from "../canvasImage";

/** The backdrop is drawn this small once, then stretched over the window: the stretch is the blur. */
export const SOFT_WIDTH = 48;
export const SOFT_HEIGHT = 27;

/** The part of a `width` × `height` image that covers a `toWidth` × `toHeight` frame, centred. */
export function coverRect(width: number, height: number, toWidth: number, toHeight: number) {
  const scale = Math.max(toWidth / width, toHeight / height);
  const sw = toWidth / scale;
  const sh = toHeight / scale;
  return { sx: (width - sw) / 2, sy: (height - sh) / 2, sw, sh };
}

/**
 * Artwork as a tiny image to stretch behind a scene. A live `blur()` over the whole window is the
 * slowest thing WebKitGTK can be asked to keep doing; a 48 × 27 picture scaled up looks the same and
 * costs nothing after it is drawn.
 */
function soften(image: HTMLImageElement): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = SOFT_WIDTH;
  canvas.height = SOFT_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const { sx, sy, sw, sh } = coverRect(image.naturalWidth, image.naturalHeight, SOFT_WIDTH, SOFT_HEIGHT);
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, SOFT_WIDTH, SOFT_HEIGHT);
  try {
    return canvas.toDataURL("image/png");
  } catch {
    // Artwork that can't be read back leaves the scene on its plain ground.
    return null;
  }
}

/** `url` softened for a backdrop, or `null` while it loads, when there is none or it fails. */
export function useSoftBackdrop(url: string | null | undefined): string | null {
  const [soft, setSoft] = useState<{ url: string; data: string | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    void loadCanvasImage(url).then((image) => {
      if (!cancelled) setSoft({ url, data: image ? soften(image) : null });
    });
    return () => {
      cancelled = true;
    };
  }, [url]);
  return url && soft?.url === url ? soft.data : null;
}
