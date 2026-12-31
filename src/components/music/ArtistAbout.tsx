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
                <Button
                  key={link.url}
                  variant="tonal"
                  size="sm"
                  title={link.url}
                  onClick={() => void openExternal(link.url)}
                  className="max-w-full min-w-0 justify-start"
                >
                  <ExternalLink className="h-4 w-4 shrink-0" />
                  <span className="truncate">{link.label}</span>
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
    <div
      onClick={() => {
        if (!expandable) return;
        if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
        setExpanded((value) => !value);
      }}
      className={`group w-full min-w-0 rounded-2xl bg-surface-container-low p-5 text-start transition-colors duration-200 ease-out sm:p-6 md:p-8 ${
        expandable ? 'cursor-pointer hover:bg-surface-container' : ''
      }`}
    >
      <div className="relative min-w-0">
        <p
          dir="auto"
          className={`whitespace-pre-line break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-chrome-neutral-300 sm:text-base ${
            !expanded && expandable ? 'line-clamp-4' : ''
          }`}
        >
          {text}
        </p>
        {!expanded && expandable ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[var(--color-surface-container-low)] via-[var(--color-surface-container-low)]/90 to-transparent transition-colors duration-200 ease-out group-hover:from-[var(--color-surface-container)] group-hover:via-[var(--color-surface-container)]/90"
          />
        ) : null}
      </div>
      {expandable ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={(event) => {
            event.stopPropagation();
            setExpanded((value) => !value);
          }}
          className="mt-4 inline-flex items-center rounded-md text-sm font-bold text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
        >
          {getString(expanded ? 'music_artist_read_less' : 'music_artist_read_more')}
        </button>
      ) : null}
    </div>
  );
}
