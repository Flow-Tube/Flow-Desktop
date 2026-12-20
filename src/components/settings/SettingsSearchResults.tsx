import { SearchX } from 'lucide-react';

import { getString } from '../../lib/i18n/index';
import { SETTINGS_CATEGORY_LABELS, revealChain, type SettingEntry } from '../../lib/settings/settingsIndex';

/** Where a result lives: its page, then any switch it sits under, as in "Player › Custom speed presets". */
const pathTo = (entry: SettingEntry) =>
  [
    getString(SETTINGS_CATEGORY_LABELS[entry.category]),
    ...revealChain(entry)
      .slice(1)
      .reverse()
      .map((step) => getString(step.title)),
  ].join(' › ');

interface SettingsSearchResultsProps {
  results: SettingEntry[];
  onOpen: (entry: SettingEntry) => void;
}

export function SettingsSearchResults({ results, onOpen }: SettingsSearchResultsProps) {
  if (results.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <SearchX className="h-8 w-8 text-chrome-neutral-500" aria-hidden="true" />
        <p className="text-sm text-chrome-neutral-400">{getString('settings_search_empty')}</p>
      </div>
    );
  }
  return (
    <ul className="mx-auto flex max-w-4xl flex-col gap-0.5 pb-8">
      {results.map((entry) => (
        <li key={`${entry.category}:${entry.title}`}>
          <button
            type="button"
            onClick={() => onOpen(entry)}
            className="w-full rounded-[4px] bg-surface-row px-5 py-3 text-start transition-colors duration-200 ease-out hover:bg-surface-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="block text-sm font-medium text-chrome-neutral-200">{getString(entry.title)}</span>
            {entry.summary && (
              <span className="mt-0.5 block text-xs text-chrome-neutral-400">{getString(entry.summary)}</span>
            )}
            <span className="mt-1 block text-xs text-primary">{pathTo(entry)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
