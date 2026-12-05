import { useCallback, useEffect, useMemo, useState } from "react";

import {
  createStoredPlaylist,
  isProtectedPlaylistId,
  loadStoredPlaylists,
  PLAYLIST_LIBRARY_UPDATED_EVENT,
  type StoredPlaylist,
} from "./playlistLibrary";
import { playlistsHolding, savablePlaylists, setVideoInPlaylist } from "./playlistMembership";
import { followPlaylistRemoval } from "./queuePlaylistEdits";
import { showSaveFailedToast, type SaveDestination } from "./saveToast";
import { noteVideoSaved } from "./videoSaved";
import type { VideoSummary } from "../types/video";

export interface PlaylistChoice {
  playlist: StoredPlaylist;
  /** The video is in it, counting a change still being written. */
  saved: boolean;
  /** A change to this playlist is being written. */
  busy: boolean;
}

const destinationOf = (playlist: StoredPlaylist): SaveDestination =>
  isProtectedPlaylistId(playlist.id) ? { kind: "watchLater" } : { kind: "playlist", id: playlist.id, name: playlist.name };

/**
 * The Save sheet's rows for one video, as Android's SaveVideoViewModel: each shows whether it
 * holds the video, and toggling one shows the new state at once and puts it back if the write fails.
 */
export function useVideoPlaylistMembership(video: VideoSummary | null) {
  const videoId = video?.id ?? null;
  const [playlists, setPlaylists] = useState<StoredPlaylist[] | null>(null);
  // Changes being written, by playlist id: they win over the loaded library, which a reload
  // mid-write would otherwise flip back for a moment.
  const [pending, setPending] = useState<ReadonlyMap<string, boolean>>(() => new Map());

  useEffect(() => {
    if (!videoId) return;
    let cancelled = false;
    setPlaylists(null);
    setPending(new Map());
    const load = () => {
      loadStoredPlaylists()
        .then((loaded) => {
          if (!cancelled) setPlaylists(loaded);
        })
        .catch((error) => {
          console.warn("Failed to load playlists for the Save sheet", error);
          if (!cancelled) setPlaylists([]);
        });
    };
    load();
    window.addEventListener(PLAYLIST_LIBRARY_UPDATED_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(PLAYLIST_LIBRARY_UPDATED_EVENT, load);
    };
  }, [videoId]);

  const holding = useMemo(
    () => (playlists && videoId ? playlistsHolding(playlists, videoId) : new Set<string>()),
    [playlists, videoId],
  );

  const choices = useMemo<PlaylistChoice[]>(
    () => savablePlaylists(playlists ?? []).map((playlist) => ({
      playlist,
      saved: pending.get(playlist.id) ?? holding.has(playlist.id),
      busy: pending.has(playlist.id),
    })),
    [playlists, pending, holding],
  );

  const write = useCallback(async (playlist: StoredPlaylist, saved: boolean): Promise<void> => {
    if (!video) return;
    setPending((current) => new Map(current).set(playlist.id, saved));
    const settle = (loaded?: StoredPlaylist[]) => {
      if (loaded) setPlaylists(loaded);
      setPending((current) => {
        const next = new Map(current);
        next.delete(playlist.id);
        return next;
      });
    };
    try {
      await setVideoInPlaylist(playlist.id, video, saved);
      if (saved) noteVideoSaved(video);
      else followPlaylistRemoval(playlist.id, video.id);
      // Read back before dropping the pending state, so the row never shows the old library.
      settle(await loadStoredPlaylists().catch(() => undefined));
    } catch (error) {
      console.error("Failed to change a playlist from the Save sheet", error);
      settle();
      showSaveFailedToast({
        destination: destinationOf(playlist),
        item: { title: video.title, image: video.thumbnailUrl, shape: "landscape" },
        removed: !saved,
        retry: () => write(playlist, saved),
      });
    }
  }, [video]);

  const toggle = useCallback((playlistId: string) => {
    const choice = choices.find((candidate) => candidate.playlist.id === playlistId);
    if (!choice || choice.busy) return;
    void write(choice.playlist, !choice.saved);
  }, [choices, write]);

  /** Makes a playlist and puts the video in it; rejects when the playlist can't be made. */
  const create = useCallback(async (name: string) => {
    const playlist = await createStoredPlaylist(name);
    await write(playlist, true);
  }, [write]);

  return { loaded: playlists !== null, choices, toggle, create };
}
