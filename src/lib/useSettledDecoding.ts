import { useCallback, useState } from "react";

/**
 * The `decoding` mode for a large picture in a scrolling feed.
 *
 * WebKit throws away the decoded copy of a picture that has scrolled out of view. With
 * `decoding="async"` it then paints the box empty and fills it in when a background decode
 * finishes, so on a HiDPI screen, where cards use the 1280 px thumbnails, whole rows scrolled
 * back into view came up blank for a moment (#660). Measured in the app on WebKitGTK 2.52.6 at
 * 3840x2160 and scale 2: empty thumbnails over up to 19% of the grid with `async`, 23% with
 * `auto`, none with `sync`.
 *
 * So the first decode runs in the background, where it cannot hold up a frame, and once it is
 * done the picture decodes together with the frame that shows it. `settle` goes in the image's
 * load handler.
 */
export function useSettledDecoding(src: string | null | undefined): {
  decoding: "async" | "sync";
  settle: (image: HTMLImageElement) => void;
} {
  const [settledSrc, setSettledSrc] = useState<string | null>(null);
  const settle = useCallback((image: HTMLImageElement) => {
    const shown = image.getAttribute("src");
    const done = () => setSettledSrc(shown);
    if (typeof image.decode === "function") image.decode().then(done, done);
    else done();
  }, []);
  return { decoding: src != null && settledSrc === src ? "sync" : "async", settle };
}
