import { useEffect, useRef, useState } from 'react';
import { Check, Disc3, Heart, ListPlus, MoreVertical, Music2, Play, Share2, Trash2, Volume2 } from 'lucide-react';

import { getString } from '../../lib/i18n/index';
import { IS_ADAPTIVE_LAYOUT } from '../../lib/adaptive/runtime';
import { artistsText, formatTime } from '../../lib/musicFormat';
import { upgradeMusicImageUrl } from '../../lib/thumbnails';
import { extractDominantColorFromImage, useDominantColor } from '../../lib/useDominantColor';
import { ColorWash, COLOR_WASH_HOST } from '../ui/ColorWash';
import { useTrackDuration } from '../../lib/trackDuration';
import { useImageFallback } from '../../lib/useImageFallback';
import { useProxiedImageUrl } from '../../lib/useProxiedImageUrl';
import { youtubeMusicWatchUrl } from '../../lib/youtubeUrl';
import { shareLink } from '../../lib/clipboard';
import { useMusicPlayerStore } from '../../store/useMusicPlayerStore';
import { useAlbumLibraryStore } from '../../store/useAlbumLibraryStore';
import { useLikesStore } from '../../store/useLikesStore';
import { toggleSongLikeWithToast } from '../../lib/songLikeToast';
import type { SongItem } from '../../types/music';
import { MusicCardMenu, type MusicMenuAction, useMusicContextMenu } from './MusicCardMenu';
import { ArtistLinks } from './ArtistLinks';
import { ExplicitBadge } from './ExplicitBadge';
import { SuspectedAiTag } from './SuspectedAiTag';
import { useAiMusicVerdict } from '../../lib/aiList/useAiList';
import { PlayingWave } from './PlayingWave';
import { useTrackBlockActions } from './useTrackBlockActions';
import { useTrackNavActions } from './useTrackNavActions';
import { useTrackDetailsAction } from './useTrackDetailsAction';
import { useTrackDownloadAction } from './useTrackDownloadAction';
import { useTrackRadioAction } from './useTrackRadioAction';

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

interface AlbumTrackRowProps {
  track: SongItem;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  /** The play count: in the Streams column, or after the artist without one. */
  streamsText?: string | null;
  showArtwork?: boolean;
  showStreamsColumn?: boolean;
  showArtist?: boolean;
  compactActions?: boolean;
  onPlay: (track: SongItem) => void;
  onAddToQueue: (track: SongItem) => void;
  onLike?: (track: SongItem) => void;
  onRemove?: (track: SongItem) => void;
  /** Set while songs are being picked: a click then picks this one instead of playing it. */
  selection?: { selected: boolean; onToggle: (track: SongItem, extendRange: boolean) => void };
}

function videoIdOf(track: SongItem): string {
  return track.videoId ?? track.id;
}

function useSongLike(track: SongItem) {
  const likedItems = useLikesStore((s) => s.items);
  const loaded = useLikesStore((s) => s.loaded);
  const load = useLikesStore((s) => s.load);
  const trackId = videoIdOf(track);

  useEffect(() => {
    if (!loaded) void load();
  }, [load, loaded]);

  const liked = likedItems.some((item) => item.kind === 'music' && item.id === trackId);

  const toggle = () => toggleSongLikeWithToast(track, liked);

  return { liked, toggle };
}

function TrackArtwork({
  track,
  onLoad,
  imageRef,
}: {
  track: SongItem;
  onLoad?: (img: HTMLImageElement) => void;
  imageRef?: React.Ref<HTMLImageElement>;
}) {
  const src = upgradeMusicImageUrl(track.thumbnail, 120);
  const imageSrc = useProxiedImageUrl(src);
  const { src: displaySrc, onError } = useImageFallback([imageSrc]);

  if (!displaySrc) {
    return (
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded bg-surface-container-high text-chrome-neutral-500">
        <Music2 className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      ref={imageRef}
      src={displaySrc}
      alt=""
      aria-hidden="true"
      loading="lazy"
      onLoad={(event) => onLoad?.(event.currentTarget)}
      onError={onError}
      className="h-10 w-10 shrink-0 rounded object-cover"
    />
  );
}

export function AlbumTrackRow({
  track,
  index,
  isCurrent,
  isPlaying,
  streamsText,
  showArtwork = false,
  showStreamsColumn = true,
  showArtist = true,
  compactActions = false,
  onPlay,
  onAddToQueue,
  onLike,
  onRemove,
  selection,
}: AlbumTrackRowProps) {
  const artistLabel = artistsText(track.artists);
  const suspectedAi = useAiMusicVerdict(track.artists.map((artist) => artist.id)) === 'warn';
  const inlineStreams = showStreamsColumn ? null : streamsText;
  const showEq = isCurrent && isPlaying;
  const [isHovered, setIsHovered] = useState(false);
  const songLike = useSongLike(track);
  const [dominantColor, setDominantColor] = useState<{ r: number; g: number; b: number } | null>(null);
  const artworkRef = useRef<HTMLImageElement | null>(null);
  const colorImageSrc = useProxiedImageUrl(upgradeMusicImageUrl(track.thumbnail, 320));
  const preloadedColor = useDominantColor(colorImageSrc);
  const playNextInQueue = useMusicPlayerStore((s) => s.playNextInQueue);
  const menu = useMusicContextMenu(true);
  const seconds = useTrackDuration(track, menu.cardRef);
  const duration = seconds == null ? '' : formatTime(seconds);
  const navActions = useTrackNavActions(track);
  const radioActions = useTrackRadioAction(track);
  const downloadActions = useTrackDownloadAction(track);
  const blockActions = useTrackBlockActions(track);
  const detailsActions = useTrackDetailsAction(track);
  const openAddToAlbum = useAlbumLibraryStore((s) => s.openAddToAlbum);
  const isHighlighted = isHovered || showEq;
  const activeColor = dominantColor ?? preloadedColor;
  const menuActions: MusicMenuAction[] = [
    {
      id: 'play-next',
      label: getString('music_play_next'),
      tileLabel: getString('menu_tile_play_next'),
      icon: <Play size={16} />,
      group: 'quick',
      onSelect: () => playNextInQueue(track),
    },
    {
      id: 'add-to-queue',
      label: getString('music_add_to_queue'),
      tileLabel: getString('menu_tile_queue'),
      icon: <ListPlus size={16} />,
      group: 'quick',
      onSelect: () => onAddToQueue(track),
    },
    ...radioActions,
    ...downloadActions,
    {
      id: 'add-to-album',
      label: getString('music_add_to_album'),
      icon: <Disc3 size={16} />,
      group: 'library',
      onSelect: () => openAddToAlbum(track),
    },
    {
      id: 'share',
      label: getString('music_share'),
      icon: <Share2 size={16} />,
      group: 'library',
      onSelect: () => void shareLink(track.title, youtubeMusicWatchUrl(videoIdOf(track))),
    },
    ...detailsActions,
    ...(onRemove
      ? ([
          {
            id: 'remove-from-album',
            label: getString('album_remove_track'),
            icon: <Trash2 size={16} />,
            group: 'library',
            danger: true,
            onSelect: () => onRemove(track),
          },
        ] as MusicMenuAction[])
      : []),
    ...navActions,
    ...blockActions,
  ];
  const resolveColor = (img?: HTMLImageElement) => {
    const source = img ?? artworkRef.current;
    if (!source || !source.complete || source.naturalWidth === 0) {
      if (preloadedColor) setDominantColor(preloadedColor);
      return;
    }
    const extracted = extractDominantColorFromImage(source);
    setDominantColor(extracted ?? preloadedColor);
  };

  useEffect(() => {
    if (showEq) resolveColor();
  }, [showEq]);

  useEffect(() => {
    setDominantColor(null);
  }, [colorImageSrc]);

  useEffect(() => {
    if (isHighlighted && preloadedColor && !dominantColor) {
      setDominantColor(preloadedColor);
    }
  }, [dominantColor, isHighlighted, preloadedColor]);

  return (
    <div
      ref={menu.cardRef}
      role={selection ? 'checkbox' : 'button'}
      aria-checked={selection ? selection.selected : undefined}
      tabIndex={0}
      onClick={(event) => (selection ? selection.onToggle(track, event.shiftKey) : onPlay(track))}
      onContextMenu={selection ? undefined : menu.openMenuFromContext}
      onMouseEnter={() => {
        setIsHovered(true);
        resolveColor();
      }}
      onMouseLeave={() => setIsHovered(false)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (selection) selection.onToggle(track, event.shiftKey);
          else onPlay(track);
        }
      }}
      className={cx(
        'group flex cursor-pointer items-center rounded-xl transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
        IS_ADAPTIVE_LAYOUT ? 'gap-2.5 px-2.5 py-2.5' : 'rounded-lg px-4 py-2',
        isCurrent || selection?.selected ? 'bg-surface-container-low' : '',
        COLOR_WASH_HOST,
      )}
    >
      <ColorWash active={isHighlighted} color={activeColor} radius={IS_ADAPTIVE_LAYOUT ? 'rounded-xl' : 'rounded-lg'} spread="row" />
      <div className={cx('relative grid shrink-0 place-items-center', IS_ADAPTIVE_LAYOUT ? 'w-7' : 'w-12')}>
        {selection ? (
          <span
            className={cx(
              'grid h-5 w-5 place-items-center rounded border transition-colors duration-200 ease-out',
              selection.selected ? 'border-primary bg-primary text-on-primary' : 'border-chrome-neutral-700 bg-surface-container',
            )}
          >
            {selection.selected ? <Check className="h-3.5 w-3.5" /> : null}
          </span>
        ) : showEq ? (
          <PlayingWave className="text-[var(--color-primary)]" />
        ) : isCurrent ? (
          <Volume2 className="h-4 w-4 text-[var(--color-primary)]" />
        ) : IS_ADAPTIVE_LAYOUT ? (
          <span className="font-mono text-sm tabular-nums text-chrome-neutral-400">
            {index + 1}
          </span>
        ) : (
          <>
            <span className="font-mono text-sm text-chrome-neutral-500 transition-opacity duration-200 ease-out group-hover:opacity-0">
              {index + 1}
            </span>
            <Play
              className="absolute h-4 w-4 text-chrome-white opacity-0 transition-opacity duration-200 ease-out group-hover:opacity-100"
              fill="currentColor"
            />
          </>
        )}
      </div>

      {showArtwork ? (
        <div className={IS_ADAPTIVE_LAYOUT ? 'shrink-0' : 'me-3 shrink-0'}>
          <TrackArtwork
            track={track}
            imageRef={artworkRef}
            onLoad={(img) => {
              if (isHighlighted) resolveColor(img);
            }}
          />
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <span
          dir="auto"
          className={cx(
            'line-clamp-1 font-medium',
            IS_ADAPTIVE_LAYOUT ? 'text-[15px] leading-snug' : null,
            isCurrent ? 'text-[var(--color-primary)]' : 'text-chrome-neutral-100',
          )}
        >
          {track.title}
        </span>
        {((showArtist && artistLabel) || inlineStreams || track.explicit || suspectedAi) && (
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-chrome-neutral-400 transition-colors duration-200 ease-out group-hover:text-chrome-neutral-300">
            {track.explicit ? <ExplicitBadge /> : null}
            {suspectedAi ? <SuspectedAiTag /> : null}
            {showArtist && artistLabel ? (
              <ArtistLinks artists={track.artists} plain={Boolean(selection)} className="line-clamp-1" />
            ) : null}
            {showArtist && artistLabel && inlineStreams ? <span aria-hidden="true">•</span> : null}
            {inlineStreams ? <span dir="auto" className="shrink-0 tabular-nums">{inlineStreams}</span> : null}
          </span>
        )}
      </div>

      {showStreamsColumn ? (
        <span dir="auto" className="hidden w-44 shrink-0 text-end text-sm tabular-nums text-chrome-neutral-500 lg:block">
          {streamsText ?? ''}
        </span>
      ) : null}

      {IS_ADAPTIVE_LAYOUT ? (
        <div className="flex shrink-0 items-center gap-0.5" data-album-row-trailing="adaptive">
          {duration ? (
            <span className="me-1 font-mono text-xs tabular-nums text-chrome-neutral-400">
              {duration}
            </span>
          ) : null}
          {selection ? null : (
            <>
              <button
                type="button"
                aria-label={getString('music_like_track')}
                aria-pressed={songLike.liked}
                onClick={(event) => {
                  event.stopPropagation();
                  void songLike.toggle();
                  onLike?.(track);
                }}
                className={cx(
                  'grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out active:bg-surface-container-high',
                  songLike.liked ? 'text-[var(--color-primary)]' : null,
                )}
              >
                <Heart className="h-4 w-4" fill={songLike.liked ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                aria-label={getString('music_more_options')}
                onClick={menu.openMenuFromDots}
                className="grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-300 transition-colors duration-200 ease-out active:bg-surface-container-high"
              >
                <MoreVertical className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="relative ms-4 h-8 w-20 shrink-0">
          <span
            className={cx(
              'absolute end-0 top-1/2 -translate-y-1/2 font-mono text-sm tabular-nums text-chrome-neutral-400 transition-opacity duration-200 ease-out',
              selection ? null : compactActions ? 'xl:group-hover:opacity-0' : 'group-hover:opacity-0',
            )}
          >
            {duration}
          </span>
          {selection ? null : <div
            className={cx(
              'absolute end-0 top-0 flex items-center gap-1 opacity-0 transition-opacity duration-200 ease-out group-hover:opacity-100',
              compactActions ? 'hidden xl:flex' : null,
            )}
          >
            <button
              type="button"
              aria-label={getString('music_like_track')}
              aria-pressed={songLike.liked}
              onClick={(event) => {
                event.stopPropagation();
                void songLike.toggle();
                onLike?.(track);
              }}
              className={cx(
                'grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100',
                songLike.liked ? 'text-[var(--color-primary)]' : null,
              )}
            >
              <Heart className="h-4 w-4" fill={songLike.liked ? 'currentColor' : 'none'} />
            </button>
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
          </div>}
        </div>
      )}
      <MusicCardMenu
        actions={menuActions}
        anchor={menu.anchor}
        onClose={menu.closeMenu}
        show={menu.showMenu}
      />
    </div>
  );
}

export default AlbumTrackRow;
