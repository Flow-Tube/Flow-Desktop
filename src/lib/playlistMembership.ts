import {
  addVideoToStoredPlaylist,
  removeVideoFromStoredPlaylist,
  type StoredPlaylist,
} from "./playlistLibrary";
import type { VideoSummary } from "../types/video";

/** Where the Save sheet can put a video: Watch Later and the viewer's own playlists. */
export const savablePlaylists = (playlists: StoredPlaylist[]): StoredPlaylist[] =>
  playlists.filter((playlist) => playlist.source === "Owned");

/** The ids of the savable playlists that hold the video. */
export const playlistsHolding = (playlists: StoredPlaylist[], videoId: string): Set<string> =>
  new Set(
    savablePlaylists(playlists)
      .filter((playlist) => playlist.tracks.some((track) => track.id === videoId))
      .map((playlist) => playlist.id),
  );

/** Puts the video in the playlist or takes it out; rejects when the playlist is gone. */
export async function setVideoInPlaylist(playlistId: string, video: VideoSummary, saved: boolean): Promise<void> {
  const updated = saved
    ? await addVideoToStoredPlaylist(playlistId, video)
    : await removeVideoFromStoredPlaylist(playlistId, video.id);
  if (!updated) throw new Error("Playlist not found");
}
