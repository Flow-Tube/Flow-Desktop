import { useEffect, useState } from "react";

import { getMusicAlbumPage, getMusicArtistPage, getMusicPlaylistPage, getMusicQueue } from "./api/music";
import { getChannelDetails, getPlaylistDetails, getVideoMetadata, resolveChannelId } from "./api/youtube";
import { BoundedMap } from "./boundedMap";
import { getPlural, getString } from "./i18n/index";
import { formatTime } from "./musicFormat";
import { linkLabel, musicItemImage, musicItemShape } from "./searchSuggestions";
import { useMusicEnabled } from "./useMusicContent";
import { formatCount } from "./utils";
import { joinIsolated } from "./direction";
import type { ParsedYoutubeUrl } from "./youtubeUrl";

export interface LinkPreview {
  title: string;
  /** What opening the link does, then what is known of it. */
  line: string;
  image: string | null;
  shape: PreviewShape;
}

export type PreviewShape = "circle" | "square" | "wide";

/** What a pasted link's row shows: null draws the plain row, `preview` null holds the picture's place. */
export type LinkPreviewState = { shape: PreviewShape; preview: LinkPreview | null } | null;

/** As long as suggestions wait, so a link typed by hand asks once. */
const WAIT_MS = 250;
const KEPT = 32;
const kept = new BoundedMap<string, LinkPreview>(KEPT);

const videoImage = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
const names = (artists: { name: string }[] | null | undefined) => (artists ?? []).map((artist) => artist.name).join(", ");

function expectedShape(parsed: ParsedYoutubeUrl, music: boolean): PreviewShape {
  switch (parsed.kind) {
    case "video":
      return parsed.music && music ? "square" : "wide";
    case "short":
    case "musicAlbum":
      return "square";
    case "playlist":
      return "wide";
    case "musicPlaylist":
      return music ? "square" : "wide";
    default:
      return "circle";
  }
}

export async function loadLinkPreview(parsed: ParsedYoutubeUrl, music: boolean): Promise<LinkPreview | null> {
  const line = (parts: (string | null | undefined)[]) => joinIsolated([linkLabel(parsed), ...parts]);
  const shape = expectedShape(parsed, music);
  const channel = async (id: string): Promise<LinkPreview> => {
    const details = await getChannelDetails(id);
    return {
      title: details.name,
      line: line([details.handle, details.subscriberCountText]),
      image: details.avatarUrl ?? null,
      shape,
    };
  };
  const artist = async (id: string): Promise<LinkPreview> => {
    const page = await getMusicArtistPage(id, { preferCached: true });
    // A plain channel has no artist page worth the name.
    if (!page.artist.title) return channel(id);
    return { title: page.artist.title, line: line([page.monthlyListenerCount]), image: page.artist.thumbnail, shape };
  };
  const playlist = async (id: string): Promise<LinkPreview> => {
    const page = await getPlaylistDetails(id);
    const count = page.videoCount ? getPlural("playlist_card_videos", page.videoCount) : null;
    const first = page.videos[0];
    return { title: page.title, line: line([page.channelName, count]), image: first ? videoImage(first.id) : null, shape };
  };

  switch (parsed.kind) {
    case "video": {
      if (parsed.music && music) {
        const song = (await getMusicQueue([parsed.videoId])).items[0];
        if (song) {
          const item = { ...song, type: "song" as const };
          return {
            title: song.title,
            line: line([names(song.artists), song.album?.name, song.duration ? formatTime(song.duration) : null]),
            image: musicItemImage(item),
            shape: musicItemShape(item),
          };
        }
      }
      const video = await getVideoMetadata(parsed.videoId);
      return {
        title: video.title,
        line: line([
          video.channelName,
          video.durationSeconds && !video.isLive ? formatTime(video.durationSeconds) : null,
          video.viewCount ? getString("watch_view_count", formatCount(video.viewCount)) : null,
        ]),
        image: videoImage(parsed.videoId),
        shape,
      };
    }
    case "short": {
      const short = await getVideoMetadata(parsed.videoId);
      const views = short.viewCount ? getString("watch_view_count", formatCount(short.viewCount)) : null;
      return { title: short.title, line: line([short.channelName, views]), image: videoImage(parsed.videoId), shape };
    }
    case "playlist":
      return playlist(parsed.playlistId);
    case "musicPlaylist": {
      if (!music) return playlist(parsed.playlistId);
      const page = await getMusicPlaylistPage(parsed.playlistId, { preferCached: true });
      return { title: page.title, line: line([page.author?.name, page.songCountText]), image: page.thumbnail, shape };
    }
    case "musicAlbum": {
      const { album } = await getMusicAlbumPage(parsed.browseId, { preferCached: true });
      return {
        title: album.title,
        line: line([names(album.artists), album.year ? String(album.year) : null]),
        image: album.thumbnail,
        shape,
      };
    }
    case "channel":
      return channel(parsed.channelId);
    case "musicArtist":
      return music ? artist(parsed.channelId) : channel(parsed.channelId);
    case "resolveChannel": {
      const id = await resolveChannelId(parsed.url);
      return parsed.music && music ? artist(id) : channel(id);
    }
  }
}

/** The preview of the link in the search box. Opening the link never waits for it. */
export function useLinkPreview(parsed: ParsedYoutubeUrl | null, enabled: boolean): LinkPreviewState {
  const music = useMusicEnabled();
  // The box parses its text again on every render, so the link is told by its content.
  const key = parsed && enabled ? JSON.stringify([music, parsed]) : null;
  const [answer, setAnswer] = useState<{ key: string; preview: LinkPreview | null } | null>(null);

  useEffect(() => {
    if (!key || kept.has(key)) return;
    let current = true;
    const timer = setTimeout(() => {
      const [withMusic, link] = JSON.parse(key) as [boolean, ParsedYoutubeUrl];
      loadLinkPreview(link, withMusic)
        .then((preview) => (preview?.title ? preview : null))
        .catch(() => null)
        .then((preview) => {
          if (preview) kept.set(key, preview);
          if (current) setAnswer({ key, preview });
        });
    }, WAIT_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key]);

  if (!key || !parsed) return null;
  const known = kept.get(key);
  if (known) return { shape: known.shape, preview: known };
  // Answered with nothing: the plain row.
  if (answer?.key === key) return null;
  return { shape: expectedShape(parsed, music), preview: null };
}
