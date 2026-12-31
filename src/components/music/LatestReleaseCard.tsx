import { useEffect, useState } from 'react';
import { BadgeCheck, Loader2, Music2, Play } from 'lucide-react';

import { joinIsolated } from '../../lib/direction';
import { getString } from '../../lib/i18n/index';
import type { LatestRelease } from '../../lib/latestRelease';
import { upgradeMusicImageUrl } from '../../lib/thumbnails';
import { useArtworkCardColors } from '../../lib/useArtworkCardColors';
import { useImageFallback } from '../../lib/useImageFallback';
import { useProxiedImageUrl } from '../../lib/useProxiedImageUrl';
import { ExplicitBadge } from './ExplicitBadge';

interface LatestReleaseCardProps {
  latest: LatestRelease;
  onOpen: () => void;
  onPlay: () => Promise<void>;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--on-card)]';

/**
 * The artist's newest album or single in that record's own colours, as Flow for Android draws it: a
 * disc slides out from behind the cover once, and the round Play plays it without opening it.
 */
export function LatestReleaseCard({ latest: { release, isSingle }, onOpen, onPlay }: LatestReleaseCardProps) {
  const [busy, setBusy] = useState(false);
  const [discOut, setDiscOut] = useState(false);
  const cover = useProxiedImageUrl(upgradeMusicImageUrl(release.thumbnail, 226));
  const { src: coverSrc, onError } = useImageFallback([cover]);
  const colors = useArtworkCardColors(cover);
  const Icon = busy ? Loader2 : Play;

  // After a frame with the disc still behind the cover, so there is something to slide from.
  useEffect(() => {
    const timer = setTimeout(() => setDiscOut(true), 50);
    return () => clearTimeout(timer);
  }, []);

  return (
    <section
      data-artist-section="latest"
      aria-label={getString('music_artist_latest_release')}
      style={colors}
      className="flex w-full items-center gap-2 rounded-3xl rounded-es-lg bg-[var(--card)] p-3 text-[var(--on-card)] transition-colors duration-300 ease-out"
    >
      <button
        type="button"
        onClick={onOpen}
        className={`group flex min-w-0 flex-1 items-center gap-3 rounded-2xl text-start ${FOCUS}`}
      >
        <span className="relative h-26 w-36 shrink-0" aria-hidden="true">
          <span
            className={`absolute inset-y-1.5 start-1.5 grid aspect-square place-items-center rounded-full bg-[var(--on-card)] transition-transform duration-500 ease-out motion-reduce:transition-none ${
              discOut ? 'translate-x-10 rtl:-translate-x-10' : ''
            }`}
          >
            <span className="absolute h-[68%] w-[68%] rounded-full border border-[var(--card)] opacity-35" />
            <span className="h-[26%] w-[26%] rounded-full bg-[var(--card-accent)]" />
          </span>
          {coverSrc ? (
            <img src={coverSrc} onError={onError} alt="" className="absolute start-0 top-0 h-26 w-26 rounded-xl object-cover" />
          ) : (
            <span className="absolute start-0 top-0 grid h-26 w-26 place-items-center rounded-xl bg-surface-container-highest text-on-surface">
              <Music2 className="h-8 w-8" />
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-1 text-sm font-medium">
            <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{getString('music_artist_latest_release')}</span>
          </span>
          <span dir="auto" className="line-clamp-2 text-xl font-bold leading-tight tracking-tight group-hover:underline">
            {release.title}
          </span>
          <span className="flex items-center gap-1.5 text-sm opacity-80">
            {release.explicit ? <ExplicitBadge /> : null}
            <span className="truncate">
              {joinIsolated([
                getString(isSingle ? 'music_release_single' : 'music_release_album'),
                String(release.year),
              ])}
            </span>
          </span>
        </span>
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label={getString('music_play')}
        title={getString('music_play')}
        onClick={() => {
          setBusy(true);
          void onPlay().finally(() => setBusy(false));
        }}
        className={`grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[var(--card-accent)] text-[var(--on-card-accent)] transition hover:opacity-90 active:scale-95 ${FOCUS}`}
      >
        <Icon className={busy ? 'h-6 w-6 animate-spin' : 'h-6 w-6'} fill={busy ? 'none' : 'currentColor'} aria-hidden="true" />
      </button>
    </section>
  );
}
