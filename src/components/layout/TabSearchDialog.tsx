import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { SearchInput } from '../ui/SearchInput';
import { tabStackLineClass } from '../ui/tabStackColor';
import { TabIconView } from './tabs/TabRow';
import { getString } from '../../lib/i18n/index';
import { currentEntry } from '../../lib/tabs/tabHistory';
import { tabIconFor } from '../../lib/tabs/tabPage';
import { searchTabs } from '../../lib/tabs/tabSearch';
import { switchToTab } from '../../lib/tabs/tabPlayback';
import { useTabSearchItems } from '../../lib/tabs/useTabSearchItems';
import { useUiStore } from '../../store/useUiStore';

/** Find an open tab by its name, channel or stack, and go to it. */
function TabSearchDialog() {
  const close = () => useUiStore.getState().setTabSearchOpen(false);
  const items = useTabSearchItems(getString('tabs_stack_unnamed'));
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const listId = useId();
  const optionRefs = useRef(new Map<string, HTMLLIElement>());

  const byId = new Map(items.map((item) => [item.id, item]));
  const results = searchTabs(query, items).flatMap((id) => byId.get(id) ?? []);
  const current = results[Math.min(highlight, results.length - 1)];

  useEffect(() => {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Stopped here so the player and the tab selection behind never see it.
      event.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (returnFocus?.isConnected) returnFocus.focus();
    };
  }, []);

  useEffect(() => {
    if (current) optionRefs.current.get(current.id)?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const choose = (id: string) => {
    close();
    switchToTab(id);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (current) choose(current.id);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (results.length === 0) return;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    setHighlight((Math.min(highlight, results.length - 1) + step + results.length) % results.length);
  };

  // In a portal: the side rail clips what it holds.
  return createPortal(
    <div className="fixed inset-0 z-[80] flex justify-center bg-chrome-black/70 p-4 pt-[12vh]" onClick={close} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={getString('tabs_search')}
        onClick={(event) => event.stopPropagation()}
        className="animate-fade-in flex h-fit max-h-[70vh] w-full max-w-lg flex-col gap-2 rounded-2xl border border-outline-soft bg-surface-container p-3"
      >
        <SearchInput
          pill
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlight(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={getString('tabs_search_placeholder')}
          aria-label={getString('tabs_search')}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={current ? `${listId}-${current.id}` : undefined}
          dir="auto"
        />
        {results.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-chrome-neutral-400">{getString('tabs_search_empty')}</p>
        ) : (
          <ul id={listId} role="listbox" aria-label={getString('tabs_search')} className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
            {results.map((item) => {
              const highlighted = item.id === current?.id;
              const details = [item.channel, item.stack].filter(Boolean).join(' · ');
              return (
                <li
                  key={item.id}
                  id={`${listId}-${item.id}`}
                  ref={(node) => {
                    if (node) optionRefs.current.set(item.id, node);
                    else optionRefs.current.delete(item.id);
                  }}
                  role="option"
                  aria-selected={highlighted}
                  aria-current={item.active ? 'page' : undefined}
                  onMouseMove={() => setHighlight(results.indexOf(item))}
                  onClick={() => choose(item.id)}
                  className={`flex h-12 shrink-0 cursor-pointer items-center gap-3 rounded-xl px-2 text-sm transition-colors duration-150 ease-out ${
                    highlighted ? 'bg-surface-container-high text-chrome-neutral-100' : 'text-chrome-neutral-300'
                  }`}
                >
                  <span className="grid w-8 shrink-0 place-items-center">
                    <TabIconView icon={tabIconFor(currentEntry(item.tab).pathname)} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span dir="auto" className={`truncate ${item.active ? 'font-semibold' : 'font-medium'}`}>
                      {item.label}
                    </span>
                    {details && (
                      <span className="flex min-w-0 items-center gap-1.5 text-xs text-chrome-neutral-400">
                        {item.stack && <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${tabStackLineClass(item.stackColor)}`} />}
                        <span dir="auto" className="truncate">{details}</span>
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Shows Search tabs while it is open, from the rail, the tab menu or Mod+Shift+A. */
export function TabSearchHost() {
  const open = useUiStore((s) => s.isTabSearchOpen);
  return open ? <TabSearchDialog /> : null;
}
