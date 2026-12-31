import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Check, ExternalLink, Music2, Play, Plus, Share2 } from 'lucide-react';

import { Button, type ButtonProps } from '../../components/ui/Button';
import { ShelfActionButton } from '../../components/ui/ShelfActionButton';
import { SoftBackdrop } from '../../components/ui/SoftBackdrop';
import { AlbumTrackRow } from '../../components/music/AlbumTrackRow';
import { ArtistAiNotice } from '../../components/music/ArtistAiNotice';
import { ArtistSkeleton } from '../../components/music/ArtistSkeleton';
import { MusicItemCard } from '../../components/music/MusicItemCard';
import { ArtistAboutSummary } from '../../components/music/ArtistAboutSummary';
import { LatestReleaseCard } from '../../components/music/LatestReleaseCard';
import { MusicShelf } from '../../components/music/MusicShelf';
import { artistListeningLine, useArtistInsights } from '../../lib/useArtistInsights';
import {
  artistHeaderStats,
  formatArtistAboutLinkLabel,
  useArtistPage,
  type ArtistMoreEndpoint,
} from '../../lib/useArtistPage';
import { loadAlbumSongs } from '../../lib/useCollectionDownloads';
import { useListenedArtists } from '../../lib/useListenedArtists';
import { usePopularSongs } from '../../lib/popularSongs';
import { usePublishTitle } from '../../lib/usePublishTitle';
import { useMusicPlayerStore } from '../../store/useMusicPlayerStore';
import { useSubscriptionStore } from '../../store/useSubscriptionStore';
import { useUiStore } from '../../store/useUiStore';
import { getString } from '../../lib/i18n/index';
import { upgradeAvatarUrl } from '../../lib/thumbnails';
import { useProxiedImageUrl } from '../../lib/useProxiedImageUrl';
import type { AlbumItem, MusicWatchTarget, SongItem } from '../../types/music';
import { artistMixQueue } from '../../lib/artistMix';
import { prefersReducedMotion } from '../../lib/motion';
import { openExternal } from '../../lib/openExternal';
import { shuffled } from '../../lib/musicRecall';
import { shareLink } from '../../lib/clipboard';
import { youtubeMusicArtistUrl } from '../../lib/youtubeUrl';
import { useBackOnline } from '../../lib/useBackOnline';

const videoIdOf = (track: SongItem) => track.videoId ?? track.id;

const POPULAR_SONGS_SHOWN = 10;
const HISTORY_SONGS_SHOWN = 6;

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

function SectionTitle({ title, onSeeAll }: { title: string; onSeeAll?: () => void }) {
  return (
    <div className="mb-3 flex items-center justify-between px-1">
      <h2 className="text-xl font-bold tracking-tight text-chrome-neutral-100">{title}</h2>
      {onSeeAll ? (
        <ShelfActionButton label={getString('music_show_all')} onClick={onSeeAll} />
      ) : null}
    </div>
  );
}

function ArtistActionButton({
  children,
  className,
  ...props
}: ButtonProps) {
  return (
    <Button
      size="lg"
      className={cx(
        'text-sm font-semibold',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]',
        className,
      )}
      {...props}
    >
      {children}
    </Button>
  );
}

export function ShuffleGlyph({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
    >
      <path d="M20 18h-3.5c-2 0-3.5-1.5-4.5-3l-4-6C7 7.5 5.5 6 3.5 6H2" />
      <path d="M20 6h-3.5c-2 0-3.5 1.5-4.5 3l-4 6C7 16.5 5.5 18 3.5 18H2" />
      <path d="M17 3l3 3-3 3" />
      <path d="M17 15l3 3-3 3" />
    </svg>
  );
}

export function RadioGlyph({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
    >
      <circle cx="12" cy="12" r="2" />
      <path d="M8.5 8.5a5 5 0 0 0 0 7" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M4.9 4.9a10 10 0 0 0 0 14.2" />
      <path d="M19.1 4.9a10 10 0 0 1 0 14.2" />
    </svg>
  );
}

function ArtistHeroScaffold({
  title,
  thumbnail,
  stats,
  hasSongs,
  following,
  listening,
  onPlay,
  onShuffle,
  onRadio,
  onToggleFollow,
  onShare,
}: {
  title: string;
  thumbnail: string | null;
  stats: string[];
  hasSongs: boolean;
  following: boolean;
  listening: string | null;
  onPlay: () => void;
  onShuffle: () => void;
  onRadio: () => void;
  onToggleFollow: () => void;
  onShare: () => void;
}) {
  const imageUrl = useProxiedImageUrl(upgradeAvatarUrl(thumbnail, 1200));

  return (
    <header className="relative flex min-h-0 w-full items-end overflow-hidden bg-[var(--color-surface)] px-4 pb-6 pt-4 sm:px-6 sm:pb-7 sm:pt-6 md:min-h-[380px] md:px-8 md:pb-8 md:pt-12">
      {imageUrl ? (
        <SoftBackdrop
          src={imageUrl}
          detail={8}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-40"
        />
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-surface-container" />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-[var(--color-surface)]/80 to-[var(--color-background)]"
      />

      <div className="relative z-10 mx-auto flex w-full max-w-[1600px] flex-col items-start gap-4 sm:gap-5 md:flex-row md:items-end md:gap-6">
        <div className="h-28 w-28 shrink-0 overflow-hidden rounded-full bg-surface-container-high shadow-2xl ring-4 ring-[var(--color-surface)] sm:h-36 sm:w-36 md:h-52 md:w-52">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt=""
              aria-hidden="true"
              decoding="async"
              className="h-full w-full object-cover object-center"
            />
          ) : (
            <div className="grid h-full w-full place-items-center text-chrome-neutral-500">
              <Music2 className="h-10 w-10 sm:h-12 sm:w-12 md:h-14 md:w-14" />
            </div>
          )}
        </div>

        <div className="flex w-full min-w-0 flex-1 flex-col items-start">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-chrome-neutral-300 sm:text-xs">
            <span>{getString('music_role_artist')}</span>
          </div>
          <h1
            dir="auto"
            className="mb-2 mt-1.5 w-full max-w-full break-words [overflow-wrap:anywhere] text-3xl font-extrabold leading-[1.08] tracking-tight text-on-surface sm:text-5xl md:mb-3 md:mt-2.5 md:text-6xl md:leading-none md:tracking-tighter lg:text-8xl"
          >
            {title}
          </h1>
          {stats.length > 0 ? (
            <div className="mt-1 flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-chrome-neutral-300 sm:text-base">
              {stats.map((part, index) => (
                <span key={`${part}-${index}`} className="inline-flex min-w-0 items-center gap-2">
                  {index > 0 ? (
                    <span aria-hidden="true" className="text-chrome-neutral-500">
                      •
                    </span>
                  ) : null}
                  <span dir="auto" className="break-words">
                    {part}
                  </span>
                </span>
              ))}
            </div>
          ) : null}
          {listening ? (
            <span className="mt-2.5 inline-flex max-w-full items-center rounded-full bg-on-surface/10 px-3 py-1 text-xs font-medium tabular-nums text-chrome-neutral-100 sm:text-sm">
              {listening}
            </span>
          ) : null}

          <div className="mt-5 flex w-full flex-wrap items-center gap-2.5 sm:mt-6 sm:gap-3">
            <ArtistActionButton
              disabled={!hasSongs}
              onClick={onPlay}
              className="h-11 bg-on-surface px-6 text-sm font-bold text-background hover:bg-on-surface/90 sm:h-12 sm:px-8 sm:text-base"
            >
              <Play className="h-4 w-4 sm:h-5 sm:w-5" fill="currentColor" strokeWidth={2.4} />
              {getString('music_play')}
            </ArtistActionButton>
            <ArtistActionButton
              onClick={onToggleFollow}
              className="h-11 bg-on-surface/10 px-4 text-sm text-on-surface hover:bg-on-surface/20 sm:h-12 sm:px-6"
              aria-pressed={following}
            >
              {following ? (
                <Check className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2.4} />
              ) : (
                <Plus className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2.4} />
              )}
              {following ? getString('music_artist_following') : getString('music_artist_follow')}
            </ArtistActionButton>
            <ArtistActionButton
              disabled={!hasSongs}
              onClick={onShuffle}
              className="h-11 w-11 bg-on-surface/10 px-0 text-chrome-neutral-50 hover:bg-on-surface/20 sm:h-12 sm:w-12 [&>svg]:shrink-0"
              aria-label={getString('music_shuffle')}
              title={getString('music_shuffle')}
            >
              <ShuffleGlyph />
            </ArtistActionButton>
            <ArtistActionButton
              disabled={!hasSongs}
              onClick={onRadio}
              className="h-11 w-11 bg-on-surface/10 px-0 text-chrome-neutral-50 hover:bg-on-surface/20 sm:h-12 sm:w-12 [&>svg]:shrink-0"
              aria-label={getString('music_radio')}
              title={getString('music_radio')}
            >
              <RadioGlyph />
            </ArtistActionButton>
            <ArtistActionButton
              onClick={onShare}
              className="h-11 w-11 bg-on-surface/10 px-0 text-chrome-neutral-50 hover:bg-on-surface/20 sm:h-12 sm:w-12 [&>svg]:shrink-0"
              aria-label={getString('music_share')}
              title={getString('music_share')}
            >
              <Share2 className="h-4 w-4 sm:h-5 sm:w-5" />
            </ArtistActionButton>
          </div>
        </div>
      </div>
    </header>
  );
}

export default function ArtistPage() {
  const { artistId } = useParams<{ artistId: string }>();
  const navigate = useNavigate();
  const playQueue = useMusicPlayerStore((state) => state.playQueue);
  const addToQueue = useMusicPlayerStore((state) => state.addToQueue);
  const currentTrack = useMusicPlayerStore((state) => state.currentTrack);
  const isPlaying = useMusicPlayerStore((state) => state.isPlaying);
  const { data, loading, error, reload } = useArtistPage(artistId);
  useBackOnline(() => void reload(), Boolean(error));
  usePublishTitle(data?.header?.title);

  const followId = (data?.header.id || artistId || '').replace('channel:', '');
  const following = useSubscriptionStore((state) => state.subscriptions.some((channel) => channel.id === followId));
  const pageRef = useRef<HTMLDivElement>(null);
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const insights = useArtistInsights(followId || null, data?.header.title);
  const topSongs = usePopularSongs(data?.header, data?.topSongs);
  const [allPopular, setAllPopular] = useState(false);
  useEffect(() => setAllPopular(false), [artistId]);
  const listened = useListenedArtists(data?.related);

  if (loading && !data) return <ArtistSkeleton />;

  if (error || !data) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6 py-24 text-center">
        <AlertTriangle className="h-8 w-8 text-chrome-neutral-500" />
        <p className="text-sm text-chrome-neutral-400">{getString('music_artist_unavailable')}</p>
        <div className="flex items-center gap-3">
          <Button variant="tonal" onClick={() => navigate(-1)}>
            {getString('music_artist_back')}
          </Button>
          <Button variant="primary" onClick={() => void reload()}>
            {getString('music_retry')}
          </Button>
        </div>
      </div>
    );
  }

  const {
    header,
    topSongsMore,
    albums,
    albumsMore,
    singles,
    singlesMore,
    latest,
    videos,
    videosMore,
    live,
    playlists,
    related,
    featuredOn,
    about,
    aboutLinks,
    shuffle,
    radio,
  } = data;
  const stats = artistHeaderStats(header.subscriberCountText, header.monthlyListenerCount);
  const currentTrackId = currentTrack ? videoIdOf(currentTrack) : null;
  const aboutExpandable = Boolean(about && about.length > 240);

  const startPlayback = (shuffle: boolean) => {
    if (!topSongs.length) return;
    const queue: SongItem[] = shuffle ? shuffled(topSongs) : topSongs;
    void playQueue(queue, 0, header.title);
  };

  // The header's own Shuffle and Radio queues; the page's top songs only when there is none.
  const startMix = async (target: MusicWatchTarget | null) => {
    if (target) {
      try {
        const queue = await artistMixQueue(target);
        if (queue.length > 0) {
          void playQueue(queue, 0, header.title);
          return;
        }
      } catch (error) {
        console.warn('Artist mix failed; shuffling the top songs instead', error);
      }
    }
    startPlayback(true);
  };

  /** The whole videos playlist, or the ones on the page when it can't be read. */
  const playAllVideos = async () => {
    const playlistId = videosMore?.browseId?.startsWith('VL') ? videosMore.browseId.slice(2) : null;
    const queue = playlistId ? await artistMixQueue({ playlistId, params: null }).catch(() => []) : [];
    void playQueue(queue.length > 0 ? queue : videos, 0, header.title);
  };

  const playFrom = (list: SongItem[], track: SongItem) => {
    const start = Math.max(0, list.findIndex((item) => videoIdOf(item) === videoIdOf(track)));
    void playQueue(list, start, header.title);
  };

  const openAlbum = (browseId: string) => navigate(`/music/album/${browseId}`);
  const playRelease = async (release: AlbumItem) => {
    const songs = await loadAlbumSongs(release).catch(() => []);
    if (songs.length > 0) void playQueue(songs, 0, release.title);
    else openAlbum(release.browseId);
  };
  const openPlaylist = (id: string) => navigate(`/music/playlist/${id}`);
  const openArtist = (id: string) => navigate(`/music/artist/${id}`);

  const share = () => {
    void shareLink(header.title, youtubeMusicArtistUrl(followId)).then((result) => {
      const { showToast } = useUiStore.getState();
      if (result === 'copied') showToast({ variant: 'success', message: getString('share_link_copied') });
      if (result === 'failed') showToast({ variant: 'error', message: getString('share_link_copy_failed') });
    });
  };

  const seeAll = (kind: 'songs' | 'albums', more: ArtistMoreEndpoint | null, sectionTitle: string) => {
    if (!more?.browseId) return;
    const query = new URLSearchParams({ browseId: more.browseId, kind, title: sectionTitle });
    if (more.params) query.set('params', more.params);
    navigate(`/music/artist/${header.id}/items?${query.toString()}`);
  };

  const showAbout = () =>
    pageRef.current
      ?.querySelector('[data-artist-section="about"]')
      ?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });

  return (
    <div ref={pageRef} className="min-h-full bg-[var(--color-background)]">
      <ArtistHeroScaffold
        // Starts over for another artist, so the last one's photo isn't kept while the new one loads.
        key={header.id}
        title={header.title}
        thumbnail={header.thumbnail}
        stats={stats}
        hasSongs={topSongs.length > 0}
        following={following}
        listening={insights ? artistListeningLine(insights) : null}
        onPlay={() => startPlayback(false)}
        onShuffle={() => void startMix(shuffle)}
        onRadio={() => void startMix(radio)}
        onToggleFollow={() => {
          if (!followId) return;
          const { subscribe, unsubscribe } = useSubscriptionStore.getState();
          if (following) void unsubscribe(followId);
          else void subscribe(followId, header.title, header.thumbnail ?? undefined, { isMusic: true });
        }}
        onShare={share}
      />

      <main className="mx-auto flex max-w-[1600px] flex-col gap-8 px-4 pt-6 sm:gap-10 sm:px-6 md:gap-12 md:px-8 md:pt-8">
        <ArtistAiNotice artistId={followId} name={header.title} />
        {latest || about ? (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-4">
            {latest ? (
              <LatestReleaseCard
                key={latest.release.browseId}
                latest={latest}
                onOpen={() => openAlbum(latest.release.browseId)}
                onPlay={() => playRelease(latest.release)}
              />
            ) : null}
            {about ? <ArtistAboutSummary about={about} onOpen={showAbout} /> : null}
          </div>
        ) : null}
        {topSongs.length > 0 ? (
          <section data-artist-section="popular">
            <SectionTitle
              title={getString('music_artist_popular')}
              onSeeAll={
                topSongsMore?.browseId
                  ? () => seeAll('songs', topSongsMore, getString('music_artist_popular'))
                  : undefined
              }
            />
            <div className="mt-4 grid gap-x-12 gap-y-2 lg:grid-cols-2">
              {topSongs.slice(0, allPopular ? undefined : POPULAR_SONGS_SHOWN).map((song, index) => {
                const songId = videoIdOf(song);
                const isCurrentSong = currentTrackId === songId;

                return (
                  <AlbumTrackRow
                    key={`${songId}-${index}`}
                    track={song}
                    index={index}
                    isCurrent={isCurrentSong}
                    isPlaying={isPlaying}
                    showArtwork
                    streamsText={song.viewsText}
                    showStreamsColumn={false}
                    compactActions
                    onPlay={() => playFrom(topSongs, song)}
                    onAddToQueue={addToQueue}
                  />
                );
              })}
            </div>
            {topSongs.length > POPULAR_SONGS_SHOWN ? (
              <Button
                variant="ghost"
                size="sm"
                className="mt-2 focus-visible:ring-2 focus-visible:ring-primary"
                aria-expanded={allPopular}
                onClick={() => setAllPopular((value) => !value)}
              >
                {getString(allPopular ? 'music_artist_read_less' : 'music_artist_show_more')}
              </Button>
            ) : null}
          </section>
        ) : null}

        {insights && insights.topTracks.length > 0 ? (
          <section data-artist-section="history">
            <SectionTitle title={getString('music_artist_your_history')} />
            <p className="mt-1 text-sm tabular-nums text-chrome-neutral-400">{artistListeningLine(insights)}</p>
            <div className="mt-4 grid gap-x-12 gap-y-2 lg:grid-cols-2">
              {insights.topTracks.slice(0, HISTORY_SONGS_SHOWN).map((song, index) => (
                <AlbumTrackRow
                  key={videoIdOf(song)}
                  track={song}
                  index={index}
                  isCurrent={currentTrackId === videoIdOf(song)}
                  isPlaying={isPlaying}
                  showArtwork
                  showStreamsColumn={false}
                  compactActions
                  onPlay={() => playFrom(insights.topTracks, song)}
                  onAddToQueue={addToQueue}
                />
              ))}
            </div>
          </section>
        ) : null}

        <section data-artist-section="discography" className="flex flex-col gap-12">
          <MusicShelf
            title={getString('music_artist_albums')}
            items={albums}
            onSeeAll={
              albumsMore?.browseId
                ? () => seeAll('albums', albumsMore, getString('music_artist_albums'))
                : undefined
            }
            renderItem={(album) => (
              <MusicItemCard
                variant="album"
                item={album}
                onPlay={() => openAlbum(album.browseId)}
                onOpen={() => openAlbum(album.browseId)}
              />
            )}
          />

          <MusicShelf
            title={getString('music_artist_singles')}
            items={singles}
            onSeeAll={
              singlesMore?.browseId
                ? () => seeAll('albums', singlesMore, getString('music_artist_singles'))
                : undefined
            }
            renderItem={(single) => (
              <MusicItemCard
                variant="album"
                item={single}
                onPlay={() => openAlbum(single.browseId)}
                onOpen={() => openAlbum(single.browseId)}
              />
            )}
          />

          <MusicShelf
            title={getString('music_artist_videos')}
            items={videos}
            onPlayAll={() => void playAllVideos()}
            renderItem={(video) => (
              <MusicItemCard variant="video" item={video} onPlay={() => playFrom(videos, video)} />
            )}
          />

          <MusicShelf
            title={getString('music_artist_live')}
            items={live}
            onPlayAll={() => void playQueue(live, 0, header.title)}
            renderItem={(video) => (
              <MusicItemCard variant="video" item={video} onPlay={() => playFrom(live, video)} />
            )}
          />
        </section>

        <MusicShelf
          title={getString('music_artist_playlists_by', header.title)}
          items={playlists}
          renderItem={(playlist) => (
            <MusicItemCard
              variant="playlist"
              item={playlist}
              onPlay={() => openPlaylist(playlist.id)}
              onOpen={() => openPlaylist(playlist.id)}
            />
          )}
        />

        <MusicShelf
          title={getString('music_artist_featured_on')}
          items={featuredOn}
          renderItem={(playlist) => (
            <MusicItemCard
              variant="playlist"
              item={playlist}
              onPlay={() => openPlaylist(playlist.id)}
              onOpen={() => openPlaylist(playlist.id)}
            />
          )}
        />

        <MusicShelf
          title={getString('music_artist_related')}
          items={related}
          skeletonShape="circle"
          renderItem={(artist) => (
            <MusicItemCard
              variant="artist"
              item={artist}
              note={listened.has(artist.id) ? getString('music_artist_in_rotation') : undefined}
              onOpen={() => openArtist(artist.id)}
            />
          )}
        />

        {about ? (
          <section data-artist-section="about" className="pb-12">
            <SectionTitle title={getString('music_artist_about')} />
            <div
              onClick={() => {
                if (!aboutExpandable) return;
                if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
                setAboutExpanded((value) => !value);
              }}
              className={cx(
                'group mt-3 w-full min-w-0 rounded-2xl bg-surface-container-low p-5 text-start transition-colors duration-200 ease-out sm:p-6 md:p-8',
                aboutExpandable && 'cursor-pointer hover:bg-surface-container',
              )}
            >
              <div className="relative min-w-0">
                <p
                  dir="auto"
                  className={cx(
                    'whitespace-pre-line break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-chrome-neutral-300 sm:text-base',
                    !aboutExpanded && aboutExpandable && 'line-clamp-4',
                  )}
                >
                  {about}
                </p>
                {!aboutExpanded && aboutExpandable ? (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[var(--color-surface-container-low)] via-[var(--color-surface-container-low)]/90 to-transparent transition-colors duration-200 ease-out group-hover:from-[var(--color-surface-container)] group-hover:via-[var(--color-surface-container)]/90"
                  />
                ) : null}
              </div>
              {aboutExpandable ? (
                <button
                  type="button"
                  aria-expanded={aboutExpanded}
                  onClick={(event) => {
                    event.stopPropagation();
                    setAboutExpanded((value) => !value);
                  }}
                  className="mt-4 inline-flex items-center rounded-md text-sm font-bold text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
                >
                  {aboutExpanded
                    ? getString('music_artist_read_less')
                    : getString('music_artist_read_more')}
                </button>
              ) : null}
            </div>
            {aboutLinks.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {aboutLinks.map((link) => (
                  <Button
                    key={link.url}
                    variant="tonal"
                    size="sm"
                    title={link.url}
                    onClick={() => void openExternal(link.url)}
                    className="max-w-full min-w-0 justify-start"
                  >
                    <ExternalLink className="h-4 w-4 shrink-0" />
                    <span className="truncate">{formatArtistAboutLinkLabel(link)}</span>
                  </Button>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}
      </main>
    </div>
  );
}
