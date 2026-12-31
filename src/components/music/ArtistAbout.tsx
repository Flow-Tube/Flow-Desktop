import { useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';

import { artistFigures, siteName, useArtistFacts } from '../../lib/artistFacts';
import { getString } from '../../lib/i18n/index';
import { openExternal } from '../../lib/openExternal';
import { DEFAULT_SEARCH_FILTER_STATE } from '../../lib/searchFilterState';
import type { ArtistAboutLink } from '../../lib/useArtistPage';
import { useRunSearch } from '../../lib/useRunSearch';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';

interface ArtistAboutProps {
  id: string;
  name: string;
  about: string | null;
  aboutLinks: ArtistAboutLink[];
  totalViews: number | null;
}

/** The end of the artist page: the bio, then figures, genres and links. */
export function ArtistAbout({ id, name, about, aboutLinks, totalViews }: ArtistAboutProps) {
  const section = useRef<HTMLElement>(null);
  const facts = useArtistFacts(id, name, section);
  const runSearch = useRunSearch();
  const figures = artistFigures(totalViews, facts);
  const genres = facts?.genres ?? [];
  const links = [
    // The bio names its sources by their address.
    ...aboutLinks.map((link) => ({ ...link, label: /^https?:/.test(link.label) ? siteName(link.url) : link.label })),
    ...(facts?.links ?? []).map((link) => ({
      url: link.url,
      label: link.officialSite ? getString('music_artist_official_site') : siteName(link.url),
    })),
  ];
  const empty = !about && figures.length === 0 && genres.length === 0 && links.length === 0;

  return (
    <section ref={section} data-artist-section="about">
      {empty ? null : (
        <div className="flex flex-col gap-4 pb-12">
          <h2 className="px-1 text-xl font-bold tracking-tight text-chrome-neutral-100">
            {getString('music_artist_about')}
          </h2>
          {about ? <Bio text={about} /> : null}
          {figures.length > 0 ? (
            <dl className="grid grid-cols-2 gap-6 rounded-2xl surface-panel p-6 md:p-8 lg:grid-cols-4">
              {figures.map((figure) => (
                <div key={figure.label} className="flex min-w-0 flex-col-reverse justify-end gap-1">
                  <dt className="text-sm text-chrome-neutral-400">{figure.label}</dt>
                  <dd dir="auto" className="break-words text-xl font-bold tracking-tight tabular-nums text-chrome-neutral-100">
                    {figure.value}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {genres.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {genres.map((genre) => (
                <Chip key={genre} type="button" dir="auto" onClick={() => runSearch(genre, { ...DEFAULT_SEARCH_FILTER_STATE, category: 'songs' })}>
                  {genre}
                </Chip>
              ))}
            </div>
          ) : null}
          {links.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {links.map((link) => (
                <Button key={link.url} variant="tonal" size="sm" onClick={() => void openExternal(link.url)}>
                  <ExternalLink className="h-4 w-4" />
                  {link.label}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

function Bio({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const expandable = text.length > 240;

  return (
    <button
      type="button"
      onClick={() => {
        if (expandable) setExpanded((value) => !value);
      }}
      aria-expanded={expandable ? expanded : undefined}
      className={`group relative w-full overflow-hidden rounded-2xl bg-surface-container-low p-6 text-start outline-none transition-colors duration-200 ease-out md:p-8 focus-visible:ring-2 focus-visible:ring-primary ${
        expandable ? 'cursor-pointer pb-16 hover:bg-surface-container md:pb-16' : 'cursor-default'
      }`}
    >
      <p
        dir="auto"
        className={`whitespace-pre-line text-base leading-relaxed text-chrome-neutral-300 transition-[max-height] duration-300 ease-out ${
          expanded || !expandable ? 'max-h-[1200px]' : 'line-clamp-4 max-h-28'
        }`}
      >
        {text}
      </p>
      {!expanded && expandable ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[var(--color-surface-container-low)] via-[var(--color-surface-container-low)]/95 to-transparent transition-colors duration-200 ease-out group-hover:from-[var(--color-surface-container)] group-hover:via-[var(--color-surface-container)]/95"
        />
      ) : null}
      {expandable ? (
        <span className="absolute bottom-5 start-6 z-10 text-sm font-bold text-chrome-neutral-100 md:start-8">
          {getString(expanded ? 'music_artist_read_less' : 'music_artist_read_more')}
        </span>
      ) : null}
    </button>
  );
}
