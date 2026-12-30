import { Plus, Search } from 'lucide-react';
import { useUiStore } from '../../../store/useUiStore';
import { getString } from '../../../lib/i18n/index';

const BUTTON =
  'grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-low hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]';

/** Search tabs and New tab, beside the open tabs. */
export function TabListActions({ onNewTab }: { onNewTab: () => void }) {
  return (
    <div className="flex shrink-0 items-center">
      <button
        type="button"
        aria-label={getString('tabs_search')}
        title={getString('tabs_search')}
        onClick={() => useUiStore.getState().setTabSearchOpen(true)}
        className={BUTTON}
      >
        <Search className="h-4 w-4" />
      </button>
      <button type="button" aria-label={getString('tabs_new')} title={getString('tabs_new')} onClick={onNewTab} className={BUTTON}>
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
