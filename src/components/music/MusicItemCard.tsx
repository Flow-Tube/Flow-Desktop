import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Heart, Library, MoreVertical, Music2, Play, Share2 } from 'lucide-react';
import type { AlbumItem, ArtistItem, EpisodeItem, PlaylistItem, PodcastItem, SongItem } from '../../types/music';
import { getString } from '../../lib/i18n/index';
import { useActiveDownloadForVideo, useIsDownloaded } from '../../lib/useDownloads';
import {
  albumCollectionMeta,
  loadAlbumSongs,
  useCollectionDownloadState,
} from '../../lib/useCollectionDownloads';
import { avatarSize, isUnavailableYoutubeThumbnail, thumbnailVideoId, upgradeAvatarUrl, upgradeMusicImageUrl, youtubeHqDefaultUrl } from '../../lib/thumbnails';
import { imageSizeStep } from '../../lib/thumbnailTiers';
import { extractDominantColorFromImage, useDominantColor } from '../../lib/useDominantColor';
import { ColorWash, COLOR_WASH_HOST } from '../ui/ColorWash';
import { useHoverWashColor } from '../../lib/useHoverWashColor';
import { useMusicPlayerStore } from '../../store/useMusicPlayerStore';
import { useAlbumLibraryStore } from '../../store/useAlbumLibraryStore';
import { useLikesStore } from '../../store/useLikesStore';
import { showSaveFailedToast, showSaveToast } from '../../lib/saveToast';
import { toggleSongLikeWithToast } from '../../lib/songLikeToast';
import { useSongMenuActions } from './useSongMenuActions';
import { useDownloadStore } from '../../store/useDownloadStore';
import { formatTime } from '../../lib/musicFormat';
import { useTrackDuration } from '../../lib/trackDuration';
import { useImageFallback } from '../../lib/useImageFallback';
import { useProxiedImageUrl } from '../../lib/useProxiedImageUrl';
import { useMusicCardMaxPx, useMusicCardWidth } from '../../lib/useMusicCardWidth';
import { youtubeMusicAlbumUrl } from '../../lib/youtubeUrl';
import { shareLink } from '../../lib/clipboard';
import { ExplicitBadge } from './ExplicitBadge';
import { SuspectedAiTag } from './SuspectedAiTag';
import { useAiMusicVerdict } from '../../lib/aiList/useAiList';
import { PlayingWave } from './PlayingWave';
import { MusicCardMenu, type MusicMenuAction, useMusicContextMenu } from './MusicCardMenu';
import { isLocalMediaId } from '../../lib/localMediaId';
import { joinIsolated } from '../../lib/direction';
import { CARD_FOCUS_ATTR } from '../../lib/cardNavigation';
import { hoverMotion } from '../../lib/platform';

type BaseProps = {
  className?: string;
  onPlay?: () => void;
  onOpen?: () => void;
  fill?: boolean;
};

export type MusicItemCardProps = BaseProps &
  (
    | { variant: 'album'; item: AlbumItem; thumbnailOverlay?: React.ReactNode; appendActions?: MusicMenuAction[] }
    | { variant: 'playlist'; item: PlaylistItem }
    | { variant: 'song'; item: SongItem }
    | { variant: 'video'; item: SongItem }
    | { variant: 'artist'; item: ArtistItem; /** Shown in place of the audience. */ note?: string }
    | { variant: 'podcast'; item: PodcastItem }
    | { variant: 'episode'; item: EpisodeItem }
    | {
        variant: 'track-list';
        item: SongItem;
        onNavigate?: () => void;
        appendActions?: MusicMenuAction[];
        /** Replaces the whole menu, for a track that isn't on YouTube. */
        menuActions?: MusicMenuAction[];
        /** Its place in a numbered list, shown before the artwork. */
        position?: number;
        /** Adds an album column, for a table with a header. */
        showAlbum?: boolean;
        /** Adds the play count after the artist. */
        showCount?: boolean;
        /** Set when the row around it already has the cover's colour. */
        plain?: boolean;
      }
  );

// --- helpers --------------------------------------------------------------

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

function artistsText(artists?: { name: string }[] | null): string {
  if (!artists?.length) return '';
  return artists.map((a) => a.name).filter(Boolean).join(', ');
}

/** "Eminem • 2.6B plays" */
function countedSubtitle(item: SongItem): string {
  return joinIsolated([artistsText(item.artists), item.viewsText]);
}

function videoIdOf(track: SongItem): string {
  return track.videoId ?? track.id;
}

/** Circular loader while a track downloads; a small "saved" badge once it is downloaded. */
function TrackDownloadIndicator({ trackId }: { trackId: string }) {
  const active = useActiveDownloadForVideo(trackId);
  const downloaded = useIsDownloaded(trackId);

  if (active) {
    const circumference = 2 * Math.PI * 7;
    const percent = active.totalBytes
      ? Math.max(0, Math.min(100, (active.downloadedBytes / active.totalBytes) * 100))
      : null;
    return (
      <span
        title={getString('download_downloading_tracks')}
        className="relative grid h-7 w-7 shrink-0 place-items-center text-[var(--color-primary)]"
      >
        <svg
          viewBox="0 0 18 18"
          className={cx('absolute inset-0 h-full w-full', percent == null && 'animate-spin')}
        >
          <circle cx="9" cy="9" r="7" fill="none" strokeWidth="2" className="stroke-chrome-neutral-700" />
          <circle
            cx="9"
            cy="9"
            r="7"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
            stroke="currentColor"
            transform="rotate(-90 9 9)"
            strokeDasharray={circumference}
            strokeDashoffset={percent == null ? circumference * 0.65 : circumference * (1 - percent / 100)}
            className={percent == null ? undefined : 'transition-[stroke-dashoffset] duration-200'}
          />
        </svg>
        <Download className="h-3 w-3 animate-pulse" />
      </span>
    );
  }

  if (downloaded) {
    return (
      <span title={getString('downloaded')} className="shrink-0 text-[var(--color-primary)]">
        <CheckCircle2 className="h-4 w-4" />
      </span>
    );
  }

  return null;
}

function useSongLike(track: SongItem | null | undefined) {
  const likedItems = useLikesStore((s) => s.items);
  const loaded = useLikesStore((s) => s.loaded);
  const load = useLikesStore((s) => s.load);

  useEffect(() => {
    if (!loaded) void load();
  }, [load, loaded]);

  const trackId = track ? videoIdOf(track) : "";
  const liked = Boolean(
    track && likedItems.some((item) => item.kind === "music" && item.id === trackId),
  );

  const toggle = async () => {
    if (!track) return;
    await toggleSongLikeWithToast(track, liked);
  };

  return { liked, toggle };
}

function albumSubtitle(item: AlbumItem): string {
  const artists = artistsText(item.artists);
  if (artists && item.year) return joinIsolated([artists, String(item.year)]);
  return artists || (item.year ? String(item.year) : '');
}

function playlistSubtitle(item: PlaylistItem): string {
  return item.author?.name || item.songCountText || '';
}

function podcastSubtitle(item: PodcastItem): string {
  return item.author?.name || item.episodeCountText || '';
}

function episodeSubtitle(item: EpisodeItem): string {
  const author = item.author?.name;
  if (author && item.publishDateText) return `${author} • ${item.publishDateText}`;
  return author || item.publishDateText || '';
}

function onKey(handler?: () => void) {
  return (e: React.KeyboardEvent) => {
    if (handler && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      handler();
    }
  };
}

// --- shared sub-components ------------------------------------------------

function Artwork({
  src,
  alt,
  rounded,
  className,
  iconSize = 'w-6 h-6',
  onLoad,
  imageRef,
  drawnPx,
}: {
  src?: string | null;
  alt: string;
  rounded: string;
  className?: string;
  iconSize?: string;
  onLoad?: (img: HTMLImageElement) => void;
  imageRef?: React.Ref<HTMLImageElement>;
  /** The widest the artwork is drawn, in CSS px; left out, as for a card filling a grid cell, it loads at full size. */
  drawnPx?: number;
}) {
  const upgradedSrc = rounded.includes('full')
    ? upgradeAvatarUrl(src, drawnPx ? avatarSize(drawnPx) : undefined)
    : upgradeMusicImageUrl(src, drawnPx ? imageSizeStep(drawnPx) : undefined);
  const imageSrc = useProxiedImageUrl(upgradedSrc);
  // YouTube answers with a grey picture when a video has none at the size asked for; every video has this one.
  const videoId = thumbnailVideoId(upgradedSrc);
  const smallerSrc = videoId ? youtubeHqDefaultUrl(videoId) : undefined;
  const { src: displaySrc, onError } = useImageFallback([imageSrc, useProxiedImageUrl(smallerSrc)]);
  if (!displaySrc) {
    return (
      <div
        className={cx(
          'grid place-items-center bg-surface-container-high text-chrome-neutral-500',
          rounded,
          className,
        )}
        aria-hidden
      >
        <Music2 className={iconSize} />
      </div>
    );
  }
  return (
    <img
      ref={imageRef}
      src={displaySrc}
      alt={alt}
      loading="lazy"
      onLoad={(event) => {
        if (isUnavailableYoutubeThumbnail(event.currentTarget)) onError();
        else onLoad?.(event.currentTarget);
      }}
      onError={onError}
      className={cx('object-cover', rounded, className)}
    />
  );
}

// --- variant renderers ----------------------------------------------------

/** Variant A — square card for albums & playlists. */
function SquareCard({
  item,
  menuKind,
  title,
  subtitle,
  thumbnail,
  onPlay,
  onOpen,
  className,
  fill,
  thumbnailOverlay,
  appendActions = [],
}: {
  item?: AlbumItem | SongItem;
  menuKind?: 'album' | 'track';
  title: string;
  subtitle: string;
  thumbnail?: string | null;
  onPlay?: () => void;
  onOpen?: () => void;
  className?: string;
  fill?: boolean;
  thumbnailOverlay?: React.ReactNode;
  appendActions?: MusicMenuAction[];
}) {
  const menu = useMusicContextMenu(Boolean(menuKind));
  const isTrack = menuKind === 'track' && item && 'videoId' in item;
  const isAlbum = menuKind === 'album' && item && 'browseId' in item;
  const songLike = useSongLike(isTrack ? item : null);
  const songActions = useSongMenuActions(isTrack ? item : null);

  const albumBrowseId = isAlbum ? item.browseId : null;
  const albumSaved = useAlbumLibraryStore((s) => (albumBrowseId ? s.isSaved(albumBrowseId) : false));
  const toggleAlbumLibrary = useAlbumLibraryStore((s) => s.toggle);
  const albumDownload = useCollectionDownloadState(albumBrowseId ?? undefined, "album");
  const openCollectionDownload = useDownloadStore((s) => s.openCollection);
  const washSrc = useProxiedImageUrl(upgradeMusicImageUrl(thumbnail, 320));
  const wash = useHoverWashColor(washSrc);
  const cardWidth = useMusicCardWidth();
  const cardMaxPx = useMusicCardMaxPx();
  const menuActions: MusicMenuAction[] = isTrack
    ? songActions
    : isAlbum
      ? [
          {
            id: 'add-to-library',
            label: getString(albumSaved ? 'music_remove_from_library' : 'music_add_to_library'),
            tileLabel: getString(albumSaved ? 'menu_tile_saved' : 'menu_tile_save'),
            icon: <Library size={16} />,
            group: 'quick',
            active: albumSaved,
            onSelect: async () => {
              const toastItem = { title: item.title, image: item.thumbnail, shape: 'square' as const };
              try {
                const nowSaved = await toggleAlbumLibrary(item);
                showSaveToast({
                  destination: { kind: 'albums' },
                  item: toastItem,
                  removed: !nowSaved,
                  undo: () => toggleAlbumLibrary(item),
                });
              } catch (error) {
                console.error('Failed to update the album library', error);
                showSaveFailedToast({ destination: { kind: 'albums' }, item: toastItem, removed: albumSaved });
              }
            },
          },
          {
            id: 'download-album',
            label: albumDownload.isComplete
              ? getString('downloaded')
              : albumDownload.active
                ? getString('downloads_downloading')
                : getString('downloads_download_album'),
            tileLabel: getString(albumDownload.isComplete ? 'menu_tile_downloaded' : 'menu_tile_download'),
            icon:
              albumDownload.isComplete ? <CheckCircle2 size={16} /> : <Download size={16} />,
            group: 'quick',
            active: albumDownload.isComplete,
            onSelect: () => {
              if (albumDownload.active) return;
              openCollectionDownload({
                kind: 'album',
                meta: albumCollectionMeta(item),
                load: () => loadAlbumSongs(item),
              });
            },
          },
          {
            id: 'share',
            label: getString('music_share'),
            tileLabel: getString('menu_tile_share'),
            icon: <Share2 size={16} />,
            group: 'quick',
            onSelect: () => void shareLink(item.title, youtubeMusicAlbumUrl(item.browseId)),
          },
          ...appendActions,
        ]
      : [];

  return (
    <div
      ref={menu.cardRef}
      role="button"
      tabIndex={0}
      {...{ [CARD_FOCUS_ATTR]: "" }}
      onClick={onOpen}
      onKeyDown={onKey(onOpen)}
      onContextMenu={menu.openMenuFromContext}
      onMouseEnter={wash.onMouseEnter}
      onMouseLeave={wash.onMouseLeave}
      className={cx(
        `group ${COLOR_WASH_HOST} flex cursor-pointer flex-col gap-3`,
        fill ? 'w-full' : cardWidth,
        'rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]',
        className,
      )}
    >
      <ColorWash active={wash.isHovered} color={wash.color} radius="rounded-2xl" bleed={6} />
      <div className="relative w-full aspect-square">
        <Artwork
          src={thumbnail}
          alt={title}
          rounded="rounded-xl"
          className="h-full w-full ring-1 ring-chrome-neutral-800/50"
          iconSize="w-10 h-10"
          drawnPx={fill ? undefined : cardMaxPx}
        />
        {thumbnailOverlay}
        {isTrack ? (
          <button
            type="button"
            aria-label={getString('music_like_track')}
            aria-pressed={songLike.liked}
            onClick={(event) => {
              event.stopPropagation();
              void songLike.toggle();
            }}
            className={cx(
              'absolute start-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-chrome-black/80 text-chrome-white opacity-0 transition-all duration-200 ease-out hover:bg-chrome-black group-hover:opacity-100',
              songLike.liked ? 'text-[var(--color-primary)] opacity-100' : null,
            )}
          >
            <Heart className="h-4 w-4" fill={songLike.liked ? 'currentColor' : 'none'} />
          </button>
        ) : null}
        {menuKind ? (
          <div className="absolute end-2 top-2">
            <button
              type="button"
              aria-label={getString('music_more_options')}
              onClick={menu.openMenuFromDots}
              className="grid h-9 w-9 place-items-center rounded-full bg-chrome-black/80 text-chrome-white opacity-0 transition-all duration-200 ease-out hover:bg-chrome-black group-hover:opacity-100"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </div>
        ) : null}
        <button
          type="button"
          aria-label={getString('music_play')}
          onClick={(e) => {
            e.stopPropagation();
            onPlay?.();
          }}
          className="absolute bottom-2 end-2 grid translate-y-1 place-items-center rounded-full bg-[var(--color-primary)] p-3 text-[var(--color-on-primary)] opacity-0 transition-all duration-200 ease-out group-hover:translate-y-0 group-hover:opacity-100 hover:scale-105"
        >
          <Play className="h-5 w-5" fill="currentColor" />
        </button>
      </div>
      <MusicCardMenu
        actions={menuActions}
        anchor={menu.anchor}
        header={{ title, subtitle, image: washSrc, imageShape: 'square' }}
        onClose={menu.closeMenu}
        show={menu.showMenu}
      />
      <div className="flex flex-col gap-0.5">
        <span dir="auto" title={title} className="line-clamp-1 font-medium text-chrome-neutral-100">{title}</span>
        {subtitle && <span dir="auto" className="line-clamp-1 text-sm text-chrome-neutral-400">{subtitle}</span>}
      </div>
    </div>
  );
}

/** Variant D — 16:9 card for music videos (distinct from square album art). */
function VideoCard16x9({
  item,
  title,
  subtitle,
  thumbnail,
  onPlay,
  onOpen,
  className,
  fill,
}: {
  item: SongItem;
  title: string;
  subtitle: string;
  thumbnail?: string | null;
  onPlay?: () => void;
  onOpen?: () => void;
  className?: string;
  fill?: boolean;
}) {
  const washSrc = useProxiedImageUrl(upgradeMusicImageUrl(thumbnail, 480));
  const wash = useHoverWashColor(washSrc);
  const cardRef = useRef<HTMLDivElement>(null);
  const seconds = useTrackDuration(item, cardRef);

  return (
    <div
      ref={cardRef}
      role="button"
      tabIndex={0}
      {...{ [CARD_FOCUS_ATTR]: "" }}
      onClick={onOpen ?? onPlay}
      onKeyDown={onKey(onOpen ?? onPlay)}
      onMouseEnter={wash.onMouseEnter}
      onMouseLeave={wash.onMouseLeave}
      className={cx(
        `group ${COLOR_WASH_HOST} flex cursor-pointer flex-col gap-3`,
        fill ? 'w-full' : 'w-[260px] md:w-[300px]',
        'rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]',
        className,
      )}
    >
      <ColorWash active={wash.isHovered} color={wash.color} radius="rounded-2xl" bleed={6} />
      <div className="relative aspect-video w-full">
        <Artwork
          src={thumbnail}
          alt={title}
          rounded="rounded-xl"
          className="h-full w-full ring-1 ring-chrome-neutral-800/50"
          iconSize="w-10 h-10"
        />
        {seconds ? (
          <span className="absolute bottom-2 end-2 rounded-md bg-chrome-black/80 px-1.5 py-0.5 text-xs font-medium tabular-nums text-chrome-white transition-opacity duration-200 ease-out group-hover:opacity-0">
            {formatTime(seconds)}
          </span>
        ) : null}
        <button
          type="button"
          aria-label={getString('music_play')}
          onClick={(e) => {
            e.stopPropagation();
            onPlay?.();
          }}
          className="absolute bottom-2 end-2 grid translate-y-1 place-items-center rounded-full bg-[var(--color-primary)] p-3 text-[var(--color-on-primary)] opacity-0 transition-all duration-200 ease-out group-hover:translate-y-0 group-hover:opacity-100 hover:scale-105"
        >
          <Play className="h-5 w-5" fill="currentColor" />
        </button>
      </div>
      <div className="flex flex-col gap-0.5">
        <span dir="auto" title={title} className="line-clamp-2 font-medium text-chrome-neutral-100">{title}</span>
        {subtitle && <span dir="auto" className="line-clamp-1 text-sm text-chrome-neutral-400">{subtitle}</span>}
      </div>
    </div>
  );
}

/** Variant B — circular card for artists. */
function CircleCard({
  title,
  subtitle,
  thumbnail,
  onOpen,
  className,
  fill,
}: {
  title: string;
  subtitle?: string | null;
  thumbnail?: string | null;
  onOpen?: () => void;
  className?: string;
  fill?: boolean;
}) {
  const washSrc = useProxiedImageUrl(upgradeAvatarUrl(thumbnail));
  const wash = useHoverWashColor(washSrc);

  return (
    <div
      role="button"
      tabIndex={0}
      {...{ [CARD_FOCUS_ATTR]: "" }}
      onClick={onOpen}
      onKeyDown={onKey(onOpen)}
      onMouseEnter={wash.onMouseEnter}
      onMouseLeave={wash.onMouseLeave}
      className={cx(
        `group ${COLOR_WASH_HOST} flex cursor-pointer flex-col items-center gap-3 text-center`,
        fill ? 'w-full' : 'w-32 md:w-40',
        'rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]',
        className,
      )}
    >
      <ColorWash active={wash.isHovered} color={wash.color} radius="rounded-2xl" bleed={6} />
      <div className={cx('aspect-square shrink-0', fill ? 'w-full' : 'w-32 md:w-40')}>
        <Artwork
          src={thumbnail}
          alt={title}
          rounded="rounded-full"
          className={`h-full w-full ring-1 ring-chrome-neutral-800/50 ${hoverMotion("transition-transform duration-200 ease-out group-hover:scale-[1.02]")}`}
          iconSize="w-10 h-10"
          drawnPx={fill ? undefined : 160}
        />
      </div>
      <div className="flex max-w-full flex-col gap-0.5">
        <span dir="auto" title={title} className="line-clamp-2 text-center font-medium text-chrome-neutral-100">{title}</span>
        {subtitle && <span dir="auto" className="line-clamp-1 text-sm tabular-nums text-chrome-neutral-400">{subtitle}</span>}
      </div>
    </div>
  );
}

/** Variant C — dense list row for tracks (Spotify "Top Tracks" style). */
function ListRow({
  item,
  onPlay,
  onNavigate,
  appendActions,
  menuActions: ownMenuActions,
  className,
  suspectedAi,
  position,
  showAlbum = false,
  showCount = false,
  plain = false,
}: {
  item: SongItem;
  suspectedAi: boolean;
  position?: number;
  showAlbum?: boolean;
  showCount?: boolean;
  plain?: boolean;
  onPlay?: () => void;
  onNavigate?: () => void;
  appendActions?: MusicMenuAction[];
  menuActions?: MusicMenuAction[];
  className?: string;
}) {
  const trackId = videoIdOf(item);
  const title = item.title;
  const subtitle = showCount ? countedSubtitle(item) : artistsText(item.artists);
  const explicit = item.explicit;
  const [isHovered, setIsHovered] = useState(false);
  const songLike = useSongLike(item);
  const [dominantColor, setDominantColor] = useState<{ r: number; g: number; b: number } | null>(null);
  const artworkRef = useRef<HTMLImageElement | null>(null);
  const colorImageSrc = useProxiedImageUrl(upgradeMusicImageUrl(item.thumbnail, 320));
  const preloadedColor = useDominantColor(colorImageSrc);
  const currentTrack = useMusicPlayerStore((s) => s.currentTrack);
  const playerIsPlaying = useMusicPlayerStore((s) => s.isPlaying);
  const songActions = useSongMenuActions(item, { onNavigate });
  const menu = useMusicContextMenu(true);
  const seconds = useTrackDuration(item, menu.cardRef);
  const duration = seconds ? formatTime(seconds) : '';
  const isPlayingTrack = !!currentTrack && videoIdOf(currentTrack) === trackId && playerIsPlaying;
  const isHighlighted = isHovered || isPlayingTrack;
  const activeColor = dominantColor ?? preloadedColor;
  const menuActions: MusicMenuAction[] = ownMenuActions ?? [...songActions, ...(appendActions ?? [])];
  const canLike = !isLocalMediaId(trackId);
  const resolveColor = (img?: HTMLImageElement) => {
    const source = img ?? artworkRef.current;
    if (!source || !source.complete || source.naturalWidth === 0) {
      return;
    }
    const extracted = extractDominantColorFromImage(source);
    setDominantColor(extracted ?? preloadedColor);
  };

  useEffect(() => {
    if (isPlayingTrack) resolveColor();
  }, [isPlayingTrack]);

  useEffect(() => {
    setDominantColor(null);
  }, [colorImageSrc]);

  return (
    <div
      ref={menu.cardRef}
      role="button"
      tabIndex={0}
      {...{ [CARD_FOCUS_ATTR]: "" }}
      onClick={onPlay}
      onKeyDown={onKey(onPlay)}
      onContextMenu={menu.openMenuFromContext}
      onMouseEnter={() => {
        setIsHovered(true);
        resolveColor();
      }}
      onMouseLeave={() => setIsHovered(false)}
      className={cx(
        `group ${COLOR_WASH_HOST} flex w-full cursor-pointer items-center gap-4 rounded-lg p-2`,
        'outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]',
        className,
      )}
    >
      {plain ? null : <ColorWash active={isHighlighted} color={activeColor} radius="rounded-lg" spread="row" />}
      {position !== undefined && (
        <span className="w-6 shrink-0 text-center text-sm tabular-nums text-chrome-neutral-500">{position}</span>
      )}
      <div className="relative h-12 w-12 shrink-0">
        <Artwork
          src={item.thumbnail}
          alt={title}
          rounded="rounded-md"
          className="h-full w-full"
          iconSize="w-5 h-5"
          drawnPx={48}
          imageRef={artworkRef}
          onLoad={(img) => {
            if (isHighlighted) resolveColor(img);
          }}
        />
        <div
          className={cx(
            'absolute inset-0 grid place-items-center rounded-md bg-chrome-black/60 transition-opacity duration-200 ease-out',
            isPlayingTrack ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          )}
        >
          {isPlayingTrack ? (
            <PlayingWave className="text-chrome-white" />
          ) : (
            <Play className="h-5 w-5 text-chrome-white" fill="currentColor" />
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" title={title} className={cx('line-clamp-1 font-medium', isPlayingTrack ? 'text-chrome-neutral-50' : 'text-chrome-neutral-100')}>
          {title}
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          {explicit && <ExplicitBadge />}
          {suspectedAi && <SuspectedAiTag />}
          {subtitle && <span dir="auto" className="line-clamp-1 text-sm text-chrome-neutral-400">{subtitle}</span>}
        </span>
      </div>

      {showAlbum && (
        <span dir="auto" className="hidden w-[28%] shrink-0 truncate text-sm text-chrome-neutral-400 md:block">
          {item.album?.name ?? ''}
        </span>
      )}

      <div className="relative h-8 w-24 shrink-0">
        <span className="absolute end-0 top-1/2 flex -translate-y-1/2 items-center gap-1.5 transition-opacity duration-200 ease-out group-hover:opacity-0">
          <TrackDownloadIndicator trackId={trackId} />
          {duration && (
            <span className="font-mono text-sm tabular-nums text-chrome-neutral-400">{duration}</span>
          )}
        </span>
        <div className="absolute end-0 top-0 flex items-center gap-1 opacity-0 transition-opacity duration-200 ease-out group-hover:opacity-100">
          {canLike && (
            <button
              type="button"
              aria-label={getString('music_like_track')}
              aria-pressed={songLike.liked}
              onClick={(event) => {
                event.stopPropagation();
                void songLike.toggle();
              }}
              className={cx(
                'grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100',
                songLike.liked ? 'text-[var(--color-primary)]' : null,
              )}
            >
              <Heart className="h-4 w-4" fill={songLike.liked ? 'currentColor' : 'none'} />
            </button>
          )}
          <div className="relative">
            <button
              type="button"
              aria-label={getString('music_more_options')}
              onClick={menu.openMenuFromDots}
              className="grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
      <MusicCardMenu
        actions={menuActions}
        anchor={menu.anchor}
        header={{ title, subtitle, image: colorImageSrc, imageShape: 'square' }}
        onClose={menu.closeMenu}
        show={menu.showMenu}
      />
    </div>
  );
}

// --- public component -----------------------------------------------------

/** The channel ids a card credits, which the AI list labels it by. */
function creditedIds(props: MusicItemCardProps): Array<string | null | undefined> {
  switch (props.variant) {
    case 'album':
    case 'song':
    case 'video':
    case 'track-list':
      return (props.item.artists ?? []).map((artist) => artist.id);
    case 'playlist':
      return [props.item.author?.id];
    default:
      return [];
  }
}

export function MusicItemCard(props: MusicItemCardProps) {
  const { className, onPlay, onOpen, fill } = props;
  const suspectedAi = useAiMusicVerdict(creditedIds(props)) === 'warn';
  // Android adds the label to a collection row's subtitle and beside a track's explicit badge.
  const labelled = (subtitle: string) => (suspectedAi ? [subtitle, getString('ai_list_label')].filter(Boolean).join(' · ') : subtitle);

  switch (props.variant) {
    case 'album':
      return (
        <SquareCard
          item={props.item}
          menuKind="album"
          title={props.item.title}
          subtitle={labelled(albumSubtitle(props.item))}
          thumbnail={props.item.thumbnail}
          onPlay={onPlay}
          onOpen={onOpen}
          className={className}
          fill={fill}
          thumbnailOverlay={props.thumbnailOverlay}
          appendActions={props.appendActions}
        />
      );
    case 'playlist':
      return (
        <SquareCard
          title={props.item.title}
          subtitle={labelled(playlistSubtitle(props.item))}
          thumbnail={props.item.thumbnail}
          onPlay={onPlay}
          onOpen={onOpen}
          className={className}
          fill={fill}
        />
      );
    case 'song':
      return (
        <SquareCard
          item={props.item}
          menuKind="track"
          title={props.item.title}
          subtitle={labelled(countedSubtitle(props.item))}
          thumbnail={props.item.thumbnail}
          onPlay={onPlay}
          onOpen={onOpen ?? onPlay}
          className={className}
          fill={fill}
        />
      );
    case 'video':
      return (
        <VideoCard16x9
          item={props.item}
          title={props.item.title}
          subtitle={labelled(countedSubtitle(props.item))}
          thumbnail={props.item.thumbnail}
          onPlay={onPlay}
          onOpen={onOpen}
          className={className}
          fill={fill}
        />
      );
    case 'artist':
      return (
        <CircleCard
          title={props.item.title}
          subtitle={props.note ?? props.item.audienceText}
          thumbnail={props.item.thumbnail}
          onOpen={onOpen}
          className={className}
          fill={fill}
        />
      );
    case 'podcast':
      return (
        <SquareCard
          title={props.item.title}
          subtitle={podcastSubtitle(props.item)}
          thumbnail={props.item.thumbnail}
          onPlay={onPlay}
          onOpen={onOpen}
          className={className}
          fill={fill}
        />
      );
    case 'episode':
      return (
        <SquareCard
          title={props.item.title}
          subtitle={episodeSubtitle(props.item)}
          thumbnail={props.item.thumbnail}
          onPlay={onPlay}
          onOpen={onOpen ?? onPlay}
          className={className}
          fill={fill}
        />
      );
    case 'track-list':
      return (
        <ListRow
          item={props.item}
          suspectedAi={suspectedAi}
          onPlay={onPlay}
          onNavigate={props.onNavigate}
          appendActions={props.appendActions}
          menuActions={props.menuActions}
          position={props.position}
          showAlbum={props.showAlbum}
          showCount={props.showCount}
          plain={props.plain}
          className={className}
        />
      );
  }
}

export default MusicItemCard;
