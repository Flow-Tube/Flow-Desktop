import { useState } from 'react';
import { Loader2, Music2, Play } from 'lucide-react';

import { joinIsolated } from '../../lib/direction';
import { getString } from '../../lib/i18n/index';
import type { LatestRelease } from '../../lib/latestRelease';
import { upgradeMusicImageUrl } from '../../lib/thumbnails';
import { useProxiedImageUrl } from '../../lib/useProxiedImageUrl';
import { Button } from '../ui/Button';
import { ExplicitBadge } from './ExplicitBadge';

interface LatestReleaseCardProps {
  latest: LatestRelease;
  onOpen: () => void;
  onPlay: () => Promise<void>;
}

/** The artist's newest album or single, above their popular songs. */
export function LatestReleaseCard({ latest: { release, isSingle }, onOpen, onPlay }: LatestReleaseCardProps) {
  const [busy, setBusy] = useState(false);
  const cover = useProxiedImageUrl(upgradeMusicImageUrl(release.thumbnail, 226));
  const Icon = busy ? Loader2 : Play;

  return (
    <section
      data-artist-section="latest"
      className="flex w-full max-w-2xl items-center gap-5 rounded-2xl surface-panel p-4"
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-5 rounded-xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {cover ? (
          <img src={cover} alt="" className="h-24 w-24 shrink-0 rounded-xl object-cover" />
        ) : (
          <span className="grid h-24 w-24 shrink-0 place-items-center rounded-xl bg-surface-container-high text-chrome-neutral-400">
            <Music2 className="h-8 w-8" />
          </span>
        )}
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-sm text-chrome-neutral-400">{getString('music_artist_latest_release')}</span>
          <span dir="auto" className="line-clamp-2 text-xl font-bold tracking-tight text-chrome-neutral-100">
            {release.title}
          </span>
          <span className="flex items-center gap-1.5 text-sm text-chrome-neutral-400">
            {release.explicit ? <ExplicitBadge /> : null}
            {joinIsolated([
              getString(isSingle ? 'music_release_single' : 'music_release_album'),
              String(release.year),
            ])}
          </span>
        </span>
      </button>
      <Button
        className="shrink-0"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void onPlay().finally(() => setBusy(false));
        }}
      >
        <Icon className={busy ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} fill={busy ? 'none' : 'currentColor'} aria-hidden="true" />
        {getString('music_play')}
      </Button>
    </section>
  );
}
