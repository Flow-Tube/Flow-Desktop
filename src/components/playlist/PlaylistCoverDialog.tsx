import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImagePlus } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { coverFromFile, setPlaylistCover } from "../../lib/iosPlaylistExtras";
import type { StoredPlaylist } from "../../lib/playlistLibrary";
import { useProxyImageSrc } from "../../lib/useImageProxy";
import { useUiStore } from "../../store/useUiStore";
import { Button } from "../ui/Button";

/** As many as anyone looks through; each is a picture to load. */
const MAX_CHOICES = 60;

/** Picks a playlist's cover from its videos or from the device's pictures. */
export function PlaylistCoverDialog({ playlist, onChanged, onClose }: {
  playlist: StoredPlaylist;
  onChanged: (playlist: StoredPlaylist) => void;
  onClose: () => void;
}) {
  const toSrc = useProxyImageSrc();
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const covers = [...new Set(playlist.tracks.map((track) => track.thumbnailUrl).filter((url): url is string => !!url))].slice(0, MAX_CHOICES);

  const choose = async (cover: () => Promise<string | null>) => {
    setBusy(true);
    try {
      const updated = await setPlaylistCover(playlist.id, await cover());
      if (updated) onChanged(updated);
      onClose();
    } catch (error) {
      console.warn("Failed to set the playlist's cover", error);
      setBusy(false);
      useUiStore.getState().showToast({ variant: "error", message: getString("ios_playlist_cover_failed") });
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[130] grid place-items-center bg-chrome-black/70 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={getString("ios_playlist_cover")}
        className="flex max-h-full w-full max-w-md flex-col gap-4 overflow-hidden rounded-2xl border border-outline-soft bg-surface-container p-5"
      >
        <h2 className="text-lg font-semibold text-chrome-neutral-100">{getString("ios_playlist_cover")}</h2>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void choose(() => coverFromFile(file));
          }}
        />
        <Button variant="tonal" disabled={busy} onClick={() => fileInput.current?.click()}>
          <ImagePlus size={16} />
          {getString("ios_playlist_cover_own")}
        </Button>
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 overflow-y-auto">
          {covers.map((url) => (
            <button
              key={url}
              type="button"
              disabled={busy}
              onClick={() => void choose(() => Promise.resolve(url))}
              className={`overflow-hidden rounded-xl ${playlist.customCover && playlist.thumbnailUrl === url ? "ring-2 ring-primary" : ""}`}
            >
              <img src={toSrc(url)} alt="" loading="lazy" className="aspect-video w-full object-cover" />
            </button>
          ))}
        </div>
        <div className="flex justify-end gap-3">
          {playlist.customCover && (
            <Button variant="ghost" disabled={busy} onClick={() => void choose(() => Promise.resolve(null))}>{getString("reset")}</Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={onClose}>{getString("cancel")}</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
