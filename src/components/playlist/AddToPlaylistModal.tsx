import React, { useCallback, useEffect, useState } from "react";
import { ListVideo, Plus, X } from "lucide-react";
import { getString } from "../../lib/i18n/index";
import { Button } from "../ui/Button";
import { PlaylistChoiceCard } from "./PlaylistChoiceCard";
import { usePlaylistModalStore } from "../../store/usePlaylistModalStore";
import { useUiStore } from "../../store/useUiStore";
import { PLAYLIST_NAME_MAX_LENGTH } from "../../lib/playlistNameLimit";
import { useSingleFlight } from "../../lib/useSingleFlight";
import { useVideoPlaylistMembership } from "../../lib/useVideoPlaylistMembership";

/** The Save sheet: each row puts the video in that playlist or takes it out, and the sheet stays open (#868). */
export function AddToPlaylistModal() {
  const addTarget = usePlaylistModalStore((s) => s.addTarget);
  const closeAddToPlaylist = usePlaylistModalStore((s) => s.closeAddToPlaylist);
  const showToast = useUiStore((s) => s.showToast);
  const { loaded, choices, toggle, create } = useVideoPlaylistMembership(addTarget);

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [isCreating, createOnce] = useSingleFlight();

  const close = useCallback(() => {
    setCreating(false);
    setNewName("");
    closeAddToPlaylist();
  }, [closeAddToPlaylist]);

  useEffect(() => {
    if (!addTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Claimed on the way down, so the player behind doesn't also act on it.
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [addTarget, close]);

  if (!addTarget) return null;

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;

    try {
      if (!await createOnce(() => create(name))) return;
      setCreating(false);
      setNewName("");
    } catch (error) {
      console.error("Failed to create playlist", error);
      showToast({
        variant: "error",
        message: getString("video_add_to_playlist_failed"),
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-chrome-black/70 p-4"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={getString("playlist_save_modal_title")}
        className="w-full max-w-sm rounded-2xl border border-outline-soft bg-surface-container p-5"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-chrome-neutral-100">
              {getString("playlist_save_modal_title")}
            </h3>
            <p dir="auto" className="mt-0.5 line-clamp-1 text-sm text-chrome-neutral-400">{addTarget.title}</p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label={getString("cancel")}
            className="shrink-0 rounded-full p-1.5 text-chrome-neutral-400 transition-colors hover:bg-surface-container-high hover:text-chrome-neutral-100"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 max-h-72 space-y-1 overflow-y-auto">
          {choices.map(({ playlist, saved, busy }) => (
            <PlaylistChoiceCard
              key={playlist.id}
              fallbackThumbnailUrl={addTarget.thumbnailUrl}
              playlist={playlist}
              saved={saved}
              busy={busy}
              onClick={() => toggle(playlist.id)}
            />
          ))}

          {loaded && choices.length === 0 && !creating && (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-chrome-neutral-800 px-4 py-8 text-center">
              <ListVideo className="h-6 w-6 text-chrome-neutral-600" />
              <p className="text-sm text-chrome-neutral-500">{getString("playlist_add_modal_empty")}</p>
            </div>
          )}
        </div>

        {creating ? (
          <form onSubmit={handleCreate} className="mt-3 flex flex-col gap-2">
            <input
              type="text"
              autoFocus
              maxLength={PLAYLIST_NAME_MAX_LENGTH}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder={getString("playlist_name_placeholder")}
              className="w-full rounded-lg border border-chrome-neutral-800 bg-surface-container-low px-3 py-2 text-sm text-chrome-neutral-100 outline-none transition-colors placeholder:text-chrome-neutral-500 focus:border-chrome-neutral-700"
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                onClick={() => setCreating(false)}
                variant="ghost"
                size="sm"
                className="text-sm text-chrome-neutral-300"
              >
                {getString("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={isCreating || !newName.trim()}
                size="sm"
                className="px-4 text-sm"
              >
                {getString("playlist_create")}
              </Button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="mt-3 flex w-full items-center gap-3 rounded-lg p-2 text-start text-sm font-medium text-[var(--color-primary)] transition-colors hover:bg-surface-container-high"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-surface-container-high">
              <Plus size={18} />
            </span>
            {getString("playlist_add_modal_create")}
          </button>
        )}
      </div>
    </div>
  );
}

export default AddToPlaylistModal;
