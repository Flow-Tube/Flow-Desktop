import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Combine, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { getPlural, getString } from "../../lib/i18n/index";
import { deletePlaylists, mergePlaylists } from "../../lib/iosPlaylistExtras";
import { getStoredPlaylistVideoCount, type StoredPlaylist } from "../../lib/playlistLibrary";
import { useUiStore } from "../../store/useUiStore";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { TextInput } from "../ui/TextInput";
import { ToggleSwitch } from "../ui/ToggleSwitch";

/** Makes one playlist of several, and can delete the ones it was made of. */
export function MergePlaylistsButton({ playlists }: { playlists: StoredPlaylist[] }) {
  const [open, setOpen] = useState(false);
  const filled = playlists.filter((playlist) => getStoredPlaylistVideoCount(playlist) > 0);
  if (filled.length < 2) return null;
  return (
    <>
      <Button variant="tonal" onClick={() => setOpen(true)} className="shrink-0">
        <Combine size={16} />
        {getString("ios_playlists_merge")}
      </Button>
      {open && <MergeDialog playlists={filled} onClose={() => setOpen(false)} />}
    </>
  );
}

function MergeDialog({ playlists, onClose }: { playlists: StoredPlaylist[]; onClose: () => void }) {
  const navigate = useNavigate();
  const [chosen, setChosen] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [deleteOriginals, setDeleteOriginals] = useState(false);
  const [busy, setBusy] = useState(false);
  const showToast = useUiStore((state) => state.showToast);
  const toggle = (id: string) => setChosen((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));

  // Undo iOS WKWebView scrolling the window upward when focusing the name input, since the backdrop
  // already reserves `--ios-keyboard-height` at the bottom.
  useEffect(() => {
    const reset = () => {
      if ((window.visualViewport?.pageTop ?? 0) > 0 || window.scrollY > 0) window.scrollTo(0, 0);
    };
    let poll = 0;
    const onFocusIn = () => {
      reset();
      window.clearInterval(poll);
      poll = window.setInterval(reset, 100);
    };
    const onFocusOut = () => {
      window.clearInterval(poll);
      reset();
    };
    const viewport = window.visualViewport;
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    viewport?.addEventListener("resize", reset);
    viewport?.addEventListener("scroll", reset);
    window.addEventListener("scroll", reset);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      viewport?.removeEventListener("resize", reset);
      viewport?.removeEventListener("scroll", reset);
      window.removeEventListener("scroll", reset);
    };
  }, []);

  const merge = async () => {
    setBusy(true);
    // In the order they were picked.
    const picked = chosen.flatMap((id) => playlists.find((playlist) => playlist.id === id) ?? []);
    try {
      const merged = await mergePlaylists(picked, name.trim() || picked.map((playlist) => playlist.name).join(" + "));
      const undo = deleteOriginals ? await deletePlaylists(new Set(chosen)) : null;
      onClose();
      showToast({
        variant: "success",
        message: getPlural("ios_playlists_merged", merged.tracks.length),
        actions: [
          ...(undo ? [{ label: getString("ios_playlists_keep_originals"), onSelect: () => void undo() }] : []),
          { label: getString("settings_open"), onSelect: () => navigate(`/playlist/${merged.id}`) },
        ],
      });
    } catch (error) {
      console.warn("Failed to merge the playlists", error);
      setBusy(false);
      showToast({ variant: "error", message: getString("ios_playlists_merge_failed") });
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[130] grid place-items-center bg-chrome-black/70 px-4 pb-[max(1rem,var(--ios-keyboard-height,0px),env(safe-area-inset-bottom,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={getString("ios_playlists_merge")}
        className="flex max-h-full w-full max-w-md flex-col gap-4 overflow-hidden rounded-2xl border border-outline-soft bg-surface-container p-5"
      >
        <h2 className="text-lg font-semibold text-chrome-neutral-100">{getString("ios_playlists_merge")}</h2>
        <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto">
          {playlists.map((playlist) => (
            <li key={playlist.id}>
              <Checkbox checked={chosen.includes(playlist.id)} onChange={() => toggle(playlist.id)} className="px-2 py-2.5">
                <span className="min-w-0 flex-1">
                  <span dir="auto" className="block truncate text-sm font-medium text-chrome-neutral-100">{playlist.name}</span>
                  <span className="block text-xs text-chrome-neutral-400">
                    {getPlural("playlist_card_videos", getStoredPlaylistVideoCount(playlist))}
                  </span>
                </span>
              </Checkbox>
            </li>
          ))}
        </ul>
        <TextInput value={name} onChange={setName} placeholder={getString("ios_playlists_merge_name")} className="w-full" />
        <div className="flex items-center justify-between gap-3 text-sm text-chrome-neutral-200">
          <span>{getString("ios_playlists_delete_originals")}</span>
          <ToggleSwitch checked={deleteOriginals} onChange={setDeleteOriginals} />
        </div>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose} disabled={busy}>{getString("cancel")}</Button>
          <Button onClick={() => void merge()} disabled={busy || chosen.length < 2}>
            {busy && <Loader2 size={16} className="animate-spin" />}
            {getString("ios_playlists_merge")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
