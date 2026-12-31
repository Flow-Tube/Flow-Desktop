import { ArrowDown } from 'lucide-react';

import { getString } from '../../lib/i18n/index';

/** The start of the bio near the top of the artist page, as a way down to the whole About section. */
export function ArtistAboutSummary({ about, onOpen }: { about: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-4 rounded-3xl rounded-ee-lg surface-panel p-5 text-start transition-colors duration-200 ease-out hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-chrome-neutral-100">{getString('music_artist_about')}</span>
        <span dir="auto" className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-chrome-neutral-300">
          {about}
        </span>
      </span>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-container-highest text-chrome-neutral-100">
        <ArrowDown className="h-5 w-5" aria-hidden="true" />
      </span>
    </button>
  );
}
