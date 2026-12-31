import { getSetting, setSetting } from "./api/db";
import { getPlaylistDetails } from "./api/youtube";
import { getPlural, getString } from "./i18n/index";
import { loadRemainingPlaylistVideos } from "./playlistPages";
import { moveAfterId } from "./listOrder";
import { withPublishedAt } from "./publishedDate";
import type { PlaylistSummary, VideoSummary } from "../types/video";

export type PlaylistSource = "Owned" | "Saved";

export interface StoredPlaylist {
  id: string;
  name: string;
  /** Title captured from the browse/search card when the user saved the playlist. */
  sourceTitle?: string | null;
  description?: string;
  tracks: VideoSummary[];
  createdAt?: string;
  source?: PlaylistSource;
  thumbnailUrl?: string | null;
  videoCountText?: string | null;
  videoCount?: number | null;
  isProtected?: boolean;
}

const PLAYLISTS_SETTING_KEY = "user_playlists";
export const WATCH_LATER_PLAYLIST_ID = "watch-later";
export const PLAYLIST_LIBRARY_UPDATED_EVENT = "flow:playlist-library-updated";

const WATCH_LATER_PLAYLIST_DEFAULTS: StoredPlaylist = {
  id: WATCH_LATER_PLAYLIST_ID,
  name: "Watch Later",
  sourceTitle: "Watch Later",
  description: "Videos saved to watch later",
  tracks: [],
  createdAt: "1970-01-01T00:00:00.000Z",
  source: "Owned",
  thumbnailUrl: null,
  videoCount: null,
  videoCountText: null,
  isProtected: true,
};

const PLACEHOLDER_PLAYLIST_TITLES = new Set([
  "unknown playlist",
  "",
]);

export const isProtectedPlaylistId = (playlistId: string) => (
  playlistId === WATCH_LATER_PLAYLIST_ID
);

export const resolvePlaylistTitle = (
  ...candidates: Array<string | null | undefined>
) => {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    if (!PLACEHOLDER_PLAYLIST_TITLES.has(trimmed.toLowerCase())) {
      return trimmed;
    }
  }

  return "Playlist";
};

export const parseVideoCountFromText = (text?: string | null): number | null => {
  if (!text) return null;
  const match = text.match(/(\d[\d,]*)/);
  if (!match?.[1]) return null;
  return Number.parseInt(match[1].replace(/,/g, ""), 10);
};

export const formatVideoCountText = (count: number) => (
  `${count} ${count === 1 ? "video" : "videos"}`
);

/** A stored count such as "12 videos" in the app's language. Stored texts stay English: other devices read them too. */
export const videoCountLabel = (text: string) => {
  const count = parseVideoCountFromText(text);
  return count === null ? text : getPlural("playlist_card_videos", count);
};

/** The card's title; the one playlist every library has is called the same everywhere in the app. */
export const playlistTitleLabel = (playlistId: string, title: string) =>
  playlistId === WATCH_LATER_PLAYLIST_ID ? getString("watch_later") : title;

export const getStoredPlaylistVideoCount = (playlist: StoredPlaylist) => {
  if ((playlist.tracks ?? []).length > 0) return playlist.tracks.length;
  if (typeof playlist.videoCount === "number" && playlist.videoCount > 0) {
    return playlist.videoCount;
  }
  const parsed = parseVideoCountFromText(playlist.videoCountText);
  return parsed ?? 0;
};

export const storedPlaylistToCardSummary = (playlist: StoredPlaylist): PlaylistSummary & {
  description?: string | null;
  videoCount?: number;
  isProtected?: boolean;
} => {
  const videoCount = getStoredPlaylistVideoCount(playlist);
  const thumbnailUrl = playlist.thumbnailUrl
    ?? playlist.tracks.map((track) => track.thumbnailUrl).find(Boolean)
    ?? null;

  const description = playlist.description
    && !/^\d+[\d,]*\s+videos?$/i.test(playlist.description.trim())
    && playlist.description !== WATCH_LATER_PLAYLIST_DEFAULTS.description
    ? playlist.description
    : null;

  return {
    type: "playlist",
    id: playlist.id,
    title: playlistTitleLabel(playlist.id, resolvePlaylistTitle(playlist.sourceTitle, playlist.name)),
    thumbnailUrl,
    videoCount,
    videoCountText: videoCountLabel(playlist.videoCountText ?? formatVideoCountText(videoCount)),
    description,
    isProtected: playlist.isProtected || isProtectedPlaylistId(playlist.id),
  };
};

export const getPlaylistTimestamp = (playlist: StoredPlaylist) => {
  if (playlist.createdAt) {
    const timestamp = Date.parse(playlist.createdAt);
    if (!Number.isNaN(timestamp)) return timestamp;
  }

  const idTimestamp = playlist.id.match(/\d+$/)?.[0];
  return idTimestamp ? Number(idTimestamp) : 0;
};

export const normalizePlaylist = (playlist: StoredPlaylist): StoredPlaylist => {
  const tracks = playlist.tracks ?? [];
  const isProtected = playlist.isProtected || isProtectedPlaylistId(playlist.id);
  const protectedDefaults = isProtectedPlaylistId(playlist.id)
    ? WATCH_LATER_PLAYLIST_DEFAULTS
    : null;
  const normalizedSourceTitle = protectedDefaults?.sourceTitle ?? playlist.sourceTitle;
  const normalizedName = protectedDefaults?.name ?? playlist.name;
  const normalizedDescription = protectedDefaults?.description ?? playlist.description;
  const videoCount = getStoredPlaylistVideoCount(playlist);

  return {
    ...playlist,
    name: resolvePlaylistTitle(normalizedSourceTitle, normalizedName),
    sourceTitle: normalizedSourceTitle,
    description: normalizedDescription,
    tracks,
    source: playlist.source ?? protectedDefaults?.source ?? "Owned",
    createdAt: playlist.createdAt ?? protectedDefaults?.createdAt ?? new Date(getPlaylistTimestamp(playlist) || Date.now()).toISOString(),
    thumbnailUrl: playlist.thumbnailUrl
      ?? tracks.map((track) => track.thumbnailUrl).find(Boolean)
      ?? null,
    videoCount: videoCount > 0 ? videoCount : playlist.videoCount ?? null,
    videoCountText: playlist.videoCountText ?? (videoCount > 0 ? formatVideoCountText(videoCount) : null),
    isProtected,
  };
};

const withRequiredPlaylists = (playlists: StoredPlaylist[]) => {
  const normalized = playlists.map(normalizePlaylist);
  const existingWatchLater = normalized.find((playlist) => (
    playlist.id === WATCH_LATER_PLAYLIST_ID
  ));
  const watchLater = normalizePlaylist({
    ...WATCH_LATER_PLAYLIST_DEFAULTS,
    ...existingWatchLater,
    id: WATCH_LATER_PLAYLIST_ID,
    name: WATCH_LATER_PLAYLIST_DEFAULTS.name,
    sourceTitle: WATCH_LATER_PLAYLIST_DEFAULTS.sourceTitle,
    description: existingWatchLater?.description ?? WATCH_LATER_PLAYLIST_DEFAULTS.description,
    tracks: existingWatchLater?.tracks ?? WATCH_LATER_PLAYLIST_DEFAULTS.tracks,
    isProtected: true,
  });

  return [
    watchLater,
    ...normalized.filter((playlist) => playlist.id !== WATCH_LATER_PLAYLIST_ID),
  ];
};

let libraryWrites: Promise<unknown> = Promise.resolve();

/**
 * Every change reads the stored library and writes it back whole, so two at once would undo
 * one another: a reorder saved while an enrichment chunk is saving, or two adds in a row. They
 * run one at a time instead. A change must not start another from inside itself.
 */
function withLibraryWrite<T>(change: () => Promise<T>): Promise<T> {
  const run = libraryWrites.then(change, change);
  libraryWrites = run.catch(() => undefined);
  return run;
}

export const loadStoredPlaylists = async () => {
  const playlistsJson = await getSetting(PLAYLISTS_SETTING_KEY);
  if (!playlistsJson) return withRequiredPlaylists([]);

  const parsedPlaylists = JSON.parse(playlistsJson) as StoredPlaylist[];
  return withRequiredPlaylists(parsedPlaylists);
};

export const getStoredPlaylistById = async (playlistId: string) => {
  const playlists = await loadStoredPlaylists();
  const playlist = playlists.find((stored) => stored.id === playlistId);
  return playlist ? normalizePlaylist(playlist) : null;
};

export const updateStoredPlaylistTracks = async (
  playlistId: string,
  tracks: VideoSummary[] | ((current: VideoSummary[]) => VideoSummary[]),
) => withLibraryWrite(async () => {
  const playlists = await loadStoredPlaylists();
  const index = playlists.findIndex((stored) => stored.id === playlistId);
  if (index === -1) return null;

  const current = playlists[index];
  if (!current) return null;

  const nextTracks = typeof tracks === "function" ? tracks(current.tracks) : tracks;
  if (nextTracks === current.tracks) return current;

  const videoCount = nextTracks.length;
  const updated: StoredPlaylist = normalizePlaylist({
    ...current,
    id: current.id,
    name: current.name,
    tracks: nextTracks,
    thumbnailUrl: nextTracks[0]?.thumbnailUrl ?? current.thumbnailUrl ?? null,
    // A saved playlist may store only part of what YouTube lists; keep its remote count.
    ...(current.source === "Saved"
      ? {}
      : {
        videoCount: videoCount > 0 ? videoCount : null,
        videoCountText: videoCount > 0 ? formatVideoCountText(videoCount) : null,
      }),
  });

  const nextPlaylists = playlists.map((stored, storedIndex) => (
    storedIndex === index ? updated : stored
  ));

  await persistStoredPlaylists(nextPlaylists);
  return updated;
});

export const removeVideoFromStoredPlaylist = (playlistId: string, videoId: string) =>
  updateStoredPlaylistTracks(playlistId, (tracks) =>
    tracks.some((track) => track.id === videoId)
      ? tracks.filter((track) => track.id !== videoId)
      : tracks,
  );

/** Puts a removed track back after the one it followed, or last when that one is gone too. */
export const restoreStoredPlaylistTrack = (
  playlistId: string,
  track: VideoSummary,
  afterId: string | null,
) => updateStoredPlaylistTracks(playlistId, (tracks) =>
  tracks.some((current) => current.id === track.id)
    ? tracks
    : moveAfterId([...tracks, track], track.id, afterId),
);

export interface RemovedTrack {
  track: VideoSummary;
  /** The track it followed, for putting it back. */
  afterId: string | null;
}

/** Takes several tracks out in one write and returns what Undo needs to put them back. */
export const removeVideosFromStoredPlaylist = async (
  playlistId: string,
  videoIds: ReadonlySet<string>,
): Promise<RemovedTrack[]> => {
  let removed: RemovedTrack[] = [];
  await updateStoredPlaylistTracks(playlistId, (tracks) => {
    removed = tracks.flatMap((track, index) => (
      videoIds.has(track.id) ? [{ track, afterId: tracks[index - 1]?.id ?? null }] : []
    ));
    return removed.length > 0 ? tracks.filter((track) => !videoIds.has(track.id)) : tracks;
  });
  return removed;
};

/** Undoes {@link removeVideosFromStoredPlaylist}; each track follows one restored before it. */
export const restoreStoredPlaylistTracks = (playlistId: string, removed: RemovedTrack[]) =>
  updateStoredPlaylistTracks(playlistId, (tracks) => removed.reduce(
    (current, { track, afterId }) => (
      current.some((held) => held.id === track.id)
        ? current
        : moveAfterId([...current, track], track.id, afterId)
    ),
    tracks,
  ));

/** Move one track to sit right after another (or first, when `afterId` is null). */
export const moveStoredPlaylistTrack = (
  playlistId: string,
  videoId: string,
  afterId: string | null,
) => updateStoredPlaylistTracks(playlistId, (tracks) => moveAfterId(tracks, videoId, afterId));

export const persistStoredPlaylists = async (playlists: StoredPlaylist[]) => {
  const now = Date.now();
  const stamped = playlists.map((playlist) => ({
    ...playlist,
    tracks: (playlist.tracks ?? []).map((track) => withPublishedAt(track, now)),
  }));
  await setSetting(PLAYLISTS_SETTING_KEY, JSON.stringify(withRequiredPlaylists(stamped)));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(PLAYLIST_LIBRARY_UPDATED_EVENT));
  }
};

export const isOwnedPlaylist = async (playlistId: string) => {
  const playlists = await loadStoredPlaylists();
  return playlists.some((playlist) => playlist.id === playlistId && playlist.source === "Owned");
};

export const isPlaylistInLibrary = async (playlistId: string) => {
  if (isProtectedPlaylistId(playlistId)) return true;
  const playlists = await loadStoredPlaylists();
  return playlists.some((playlist) => playlist.id === playlistId);
};

export const savePlaylistToLibrary = async (playlist: PlaylistSummary) => {
  if (isProtectedPlaylistId(playlist.id)) return loadStoredPlaylists();

  let details: Awaited<ReturnType<typeof getPlaylistDetails>> | null = null;
  try {
    details = await getPlaylistDetails(playlist.id);
  } catch (error) {
    console.warn("Failed to fetch playlist details while saving", error);
  }

  // The pages are fetched before taking the library, so a slow save never holds up other changes.
  let fetchedVideos = details?.videos ?? [];
  if (details?.nextPageToken) {
    try {
      fetchedVideos = await loadRemainingPlaylistVideos(playlist.id, fetchedVideos, details.nextPageToken);
    } catch (error) {
      console.warn("Failed to fetch every playlist page while saving", error);
    }
  }

  return withLibraryWrite(async () => {
    const playlists = await loadStoredPlaylists();
    const existingPlaylist = playlists.find((storedPlaylist) => storedPlaylist.id === playlist.id);
    const addedAt = Date.now();
    const existingAddedAt = new Map(
      (existingPlaylist?.tracks ?? []).map((track) => [track.id, track.addedAtInPlaylist]),
    );
    const fetchedTracks = fetchedVideos.map((track) => ({
      ...track,
      addedAtInPlaylist: existingAddedAt.get(track.id) ?? addedAt,
    }));
    const parsedCount = parseVideoCountFromText(playlist.videoCountText);
    const videoCount = details?.videoCount
      ?? (fetchedTracks.length > 0 ? fetchedTracks.length : null)
      ?? parsedCount
      ?? existingPlaylist?.videoCount
      ?? 0;

    const thumbnailUrl = playlist.thumbnailUrl
      ?? fetchedTracks[0]?.thumbnailUrl
      ?? existingPlaylist?.thumbnailUrl
      ?? null;

    const resolvedName = resolvePlaylistTitle(
      playlist.title,
      details?.title,
      existingPlaylist?.sourceTitle,
      existingPlaylist?.name,
    );

    const savedPlaylist: StoredPlaylist = {
      id: playlist.id,
      name: resolvedName,
      sourceTitle: playlist.title.trim() || existingPlaylist?.sourceTitle || resolvedName,
      description: details?.description?.trim() || existingPlaylist?.description || "Saved playlist",
      tracks: fetchedTracks.length > 0 ? fetchedTracks : (existingPlaylist?.tracks ?? []),
      createdAt: existingPlaylist?.createdAt ?? new Date().toISOString(),
      source: "Saved",
      thumbnailUrl,
      videoCount: videoCount > 0 ? videoCount : null,
      videoCountText: playlist.videoCountText ?? (videoCount > 0 ? formatVideoCountText(videoCount) : null),
    };

    const updatedPlaylists = existingPlaylist
      ? playlists.map((storedPlaylist) => (
        storedPlaylist.id === playlist.id ? savedPlaylist : storedPlaylist
      ))
      : [...playlists, savedPlaylist];

    await persistStoredPlaylists(updatedPlaylists);
    return updatedPlaylists;
  });
};

export const removePlaylistFromLibrary = async (playlistId: string) => {
  if (isProtectedPlaylistId(playlistId)) return loadStoredPlaylists();

  return withLibraryWrite(async () => {
    const playlists = await loadStoredPlaylists();
    const updatedPlaylists = playlists.filter((playlist) => playlist.id !== playlistId);
    await persistStoredPlaylists(updatedPlaylists);
    return updatedPlaylists;
  });
};

export const createStoredPlaylist = async (
  name: string,
  description = "",
) => withLibraryWrite(async () => {
  const playlists = await loadStoredPlaylists();
  const playlist: StoredPlaylist = normalizePlaylist({
    id: `playlist-${Date.now()}`,
    name: name.trim() || "Untitled playlist",
    description: description.trim(),
    tracks: [],
    createdAt: new Date().toISOString(),
    source: "Owned",
    thumbnailUrl: null,
    videoCount: null,
    videoCountText: null,
  });

  await persistStoredPlaylists([...playlists, playlist]);
  return playlist;
});

/** A new playlist of your own holding `tracks`, as read from a playlist file. */
export const importStoredPlaylist = async (
  name: string,
  description: string,
  tracks: VideoSummary[],
) => withLibraryWrite(async () => {
  const playlists = await loadStoredPlaylists();
  const playlist = normalizePlaylist({
    id: `playlist-${Date.now()}`,
    name,
    description,
    tracks,
    createdAt: new Date().toISOString(),
    source: "Owned",
    videoCount: tracks.length,
    videoCountText: formatVideoCountText(tracks.length),
  });
  await persistStoredPlaylists([...playlists, playlist]);
  return playlist;
});

export const addVideoToStoredPlaylist = async (
  playlistId: string,
  video: VideoSummary,
) => {
  if (isProtectedPlaylistId(playlistId)) return addVideoToWatchLater(video);

  return withLibraryWrite(async () => {
    const playlists = await loadStoredPlaylists();
    let updatedPlaylist: StoredPlaylist | null = null;
    const nextPlaylists = playlists.map((playlist) => {
      if (playlist.id !== playlistId || playlist.source !== "Owned") return playlist;
      if (playlist.tracks.some((track) => track.id === video.id)) {
        updatedPlaylist = playlist;
        return playlist;
      }

      const tracks = [...playlist.tracks, { ...video, addedAtInPlaylist: Date.now() }];
      updatedPlaylist = normalizePlaylist({
        ...playlist,
        tracks,
        thumbnailUrl: playlist.thumbnailUrl ?? video.thumbnailUrl ?? null,
        videoCount: tracks.length,
        videoCountText: formatVideoCountText(tracks.length),
      });
      return updatedPlaylist;
    });

    if (!updatedPlaylist) return null;

    await persistStoredPlaylists(nextPlaylists);
    return updatedPlaylist;
  });
};

/** Adds every video the playlist lacks, in order; Watch Later keeps its newest-first order. */
export const addVideosToStoredPlaylist = async (
  playlistId: string,
  videos: VideoSummary[],
): Promise<{ playlist: StoredPlaylist; added: number } | null> => withLibraryWrite(async () => {
  const playlists = await loadStoredPlaylists();
  const target = playlists.find((playlist) => playlist.id === playlistId && playlist.source === "Owned");
  if (!target) return null;

  const held = new Set(target.tracks.map((track) => track.id));
  const addedAt = Date.now();
  const incoming = videos.filter((video) => {
    if (held.has(video.id)) return false;
    held.add(video.id);
    return true;
  }).map((video) => ({ ...video, addedAtInPlaylist: addedAt }));
  if (incoming.length === 0) return { playlist: target, added: 0 };

  const tracks = isProtectedPlaylistId(playlistId)
    ? [...[...incoming].reverse(), ...target.tracks]
    : [...target.tracks, ...incoming];
  const updated = normalizePlaylist({
    ...target,
    tracks,
    thumbnailUrl: target.thumbnailUrl ?? tracks[0]?.thumbnailUrl ?? null,
    videoCount: tracks.length,
    videoCountText: formatVideoCountText(tracks.length),
  });
  await persistStoredPlaylists(playlists.map((playlist) => (playlist.id === playlistId ? updated : playlist)));
  return { playlist: updated, added: incoming.length };
});

/** Renames an owned playlist and sets its description. Built-in and saved playlists keep theirs. */
export const updateStoredPlaylistDetails = async (
  playlistId: string,
  name: string,
  description: string,
): Promise<StoredPlaylist | null> => withLibraryWrite(async () => {
  const playlists = await loadStoredPlaylists();
  const target = playlists.find((playlist) => playlist.id === playlistId);
  if (!target || target.source !== "Owned" || isProtectedPlaylistId(playlistId)) return null;

  const updated = normalizePlaylist({
    ...target,
    name: name.trim() || target.name,
    // The title captured on saving outranks the name, so it has to follow a rename.
    sourceTitle: target.sourceTitle ? name.trim() || target.sourceTitle : target.sourceTitle,
    description: description.trim(),
  });
  await persistStoredPlaylists(playlists.map((playlist) => (playlist.id === playlistId ? updated : playlist)));
  return updated;
});

export const addVideoToWatchLater = async (video: VideoSummary) => withLibraryWrite(async () => {
  const playlists = await loadStoredPlaylists();
  const nextPlaylists = playlists.map((playlist) => {
    if (playlist.id !== WATCH_LATER_PLAYLIST_ID) return playlist;
    if (playlist.tracks.some((track) => track.id === video.id)) return playlist;

    const tracks = [{ ...video, addedAtInPlaylist: Date.now() }, ...playlist.tracks];
    return normalizePlaylist({
      ...playlist,
      tracks,
      thumbnailUrl: playlist.thumbnailUrl ?? video.thumbnailUrl ?? null,
      videoCount: tracks.length,
      videoCountText: formatVideoCountText(tracks.length),
    });
  });

  await persistStoredPlaylists(nextPlaylists);
  return getStoredPlaylistById(WATCH_LATER_PLAYLIST_ID);
});

export const removeVideoFromWatchLater = async (videoId: string) => {
  await removeVideoFromStoredPlaylist(WATCH_LATER_PLAYLIST_ID, videoId);
  return getStoredPlaylistById(WATCH_LATER_PLAYLIST_ID);
};
