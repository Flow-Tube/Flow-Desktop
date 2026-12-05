import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { useUiStore } from "../../store/useUiStore";
import type { RecapSummary } from "../api/recap";
import type { TitlesRecap } from "../api/titles";
import { savePngImage } from "../api/files";
import { copyPng } from "../clipboard";
import { getString } from "../i18n/index";
import { useChannelAvatar } from "../useChannelAvatar";
import { blobToBase64, loadCanvasImage } from "../canvasImage";
import grainUrl from "../../assets/story-grain.png";
import { posterData, posterPalette, renderPosterBlob, titlesPosterData, type PosterData } from "./recapPoster";
import { loadStoryFonts } from "./storyFonts";

/** An image shipped with the app; it needs no proxy and never taints the canvas. */
function loadBundledImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** What the story's last page needs of its card: a preview, and ways to save and copy it. */
export type PosterHandle = ReturnType<typeof usePoster>;

/** Draws a card once per data, for showing, saving as `fileName` and copying. */
function usePoster(data: PosterData, faceUrls: (string | null | undefined)[], tint: CSSProperties, fileName: string) {
  const showToast = useUiStore((state) => state.showToast);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const blob = useRef<Promise<Blob | null> | null>(null);
  const faces = faceUrls.join("\n");

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setFailed(false);
    // A canvas draws in whatever face is loaded, so the story's faces have to be in first.
    const rendering = Promise.all([Promise.all(faces.split("\n").map((face) => loadCanvasImage(face || null))), loadBundledImage(grainUrl), loadStoryFonts()]).then(
      ([pictures, grain]) => renderPosterBlob(data, { faces: pictures, grain }, posterPalette(tint)),
    );
    blob.current = rendering;
    void rendering.then((rendered) => {
      if (cancelled) return;
      if (!rendered) {
        setFailed(true);
        return;
      }
      url = URL.createObjectURL(rendered);
      setPreviewUrl(url);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [data, faces, tint]);

  const save = useCallback(async () => {
    const image = await blob.current;
    if (!image) return;
    try {
      const saved = await savePngImage(await blobToBase64(image), fileName, getString("recap_story_save"));
      if (saved) showToast({ variant: "success", message: getString("recap_story_saved") });
    } catch (error) {
      console.warn("Failed to save the recap poster", error);
      showToast({ variant: "error", message: getString("recap_story_save_failed") });
    }
  }, [fileName, showToast]);

  const copy = useCallback(async () => {
    const pending = blob.current;
    if (!pending) return;
    const image = pending.then((rendered) => {
      if (!rendered) throw new Error("No poster to copy");
      return rendered;
    });
    const copied = await copyPng(image);
    showToast(
      copied
        ? { variant: "success", message: getString("recap_story_copied") }
        : { variant: "error", message: getString("recap_story_copy_failed") },
    );
  }, [showToast]);

  return { previewUrl, failed, save, copy };
}

/** The Video and Music card, with the top channel's and artist's faces. */
export function useRecapPoster(summary: RecapSummary, period: string, periodLabel: string, tint: CSSProperties): PosterHandle {
  const channel = summary.video.topChannels[0];
  const lookedUp = useChannelAvatar(channel && !channel.imageUrl ? channel.id : null);
  const data = useMemo(() => posterData(summary, periodLabel), [summary, periodLabel]);
  const artist = summary.music.topArtists[0];
  // In the order the card names them, leaving out the ones it leaves out.
  const faces = [channel?.name ? channel.imageUrl || lookedUp : undefined, artist?.name ? artist.imageUrl : undefined].filter((face) => face !== undefined);
  return usePoster(data, faces, tint, `flow-recap-${period}.png`);
}

/** The Movies & TV card, with the two most watched titles' posters. */
export function useTitlesPoster(recap: TitlesRecap, period: string, periodLabel: string, tint: CSSProperties): PosterHandle {
  const data = useMemo(() => titlesPosterData(recap, periodLabel), [recap, periodLabel]);
  const faces = recap.topTitles.slice(0, 2).filter((row) => row.name).map((row) => row.image);
  return usePoster(data, faces, tint, `flow-cinema-${period}.png`);
}
