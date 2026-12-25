import { getPlaylistDetails } from "./api/youtube";
import {
  getStoredPlaylistVideoCount,
  importStoredPlaylist,
  loadStoredPlaylists,
  normalizePlaylist,
  persistStoredPlaylists,
  type StoredPlaylist,
} from "./playlistLibrary";
import { loadRemainingPlaylistVideos } from "./playlistPages";
import type { VideoSummary } from "../types/video";

const COVER_WIDTH = 640;
const COVER_HEIGHT = 360;

/** A saved playlist can be stored with only the first of its videos. */
async function everyVideo(playlist: StoredPlaylist): Promise<VideoSummary[]> {
  if (playlist.source !== "Saved" || playlist.tracks.length >= getStoredPlaylistVideoCount(playlist)) return playlist.tracks;
  const details = await getPlaylistDetails(playlist.id);
  return loadRemainingPlaylistVideos(playlist.id, details.videos, details.nextPageToken);
}

/** The videos of several playlists one after another, each only once. */
export function joinVideos(lists: VideoSummary[][]): VideoSummary[] {
  const seen = new Set<string>();
  return lists.flat().filter((video) => !seen.has(video.id) && seen.add(video.id));
}

/** Makes one playlist of several. Fails before anything is changed when one of them can't be read whole. */
export async function mergePlaylists(playlists: StoredPlaylist[], name: string): Promise<StoredPlaylist> {
  const lists = await Promise.all(playlists.map(everyVideo));
  return importStoredPlaylist(name, "", joinVideos(lists));
}

/** Takes playlists out of the library and returns the way to put them back. */
export async function deletePlaylists(ids: ReadonlySet<string>): Promise<() => Promise<void>> {
  const before = await loadStoredPlaylists();
  const removed = before.filter((playlist) => ids.has(playlist.id) && !playlist.isProtected);
  await persistStoredPlaylists(before.filter((playlist) => !removed.includes(playlist)));
  return async () => {
    const now = await loadStoredPlaylists();
    const held = new Set(now.map((playlist) => playlist.id));
    await persistStoredPlaylists([...now, ...removed.filter((playlist) => !held.has(playlist.id))]);
  };
}

/** Gives a playlist a cover of its own; null goes back to its first video's. */
export async function setPlaylistCover(playlistId: string, cover: string | null): Promise<StoredPlaylist | null> {
  const playlists = await loadStoredPlaylists();
  const target = playlists.find((playlist) => playlist.id === playlistId);
  if (!target) return null;
  const updated = normalizePlaylist({
    ...target,
    customCover: cover !== null,
    thumbnailUrl: cover ?? target.tracks[0]?.thumbnailUrl ?? null,
  });
  await persistStoredPlaylists(playlists.map((playlist) => (playlist.id === playlistId ? updated : playlist)));
  return updated;
}

/** A picture from the device, cut to a cover's shape and small enough to keep with the playlist. */
export async function coverFromFile(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = COVER_WIDTH;
    canvas.height = COVER_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas to draw the cover on");
    const scale = Math.max(COVER_WIDTH / image.naturalWidth, COVER_HEIGHT / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    context.drawImage(image, (COVER_WIDTH - width) / 2, (COVER_HEIGHT - height) / 2, width, height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}
