import type { MouseEvent } from 'react';
import { Volume2, X } from 'lucide-react';
import type { TabItemProps } from './TabRailItem';

/** One open tab in the bar under the top bar: as wide as its place in the row. */
export function TabBarItem({
  label,
  icon,
  active,
  playing,
  selected = false,
  selectedLabel,
  stackLineClass,
  closeLabel,
  playingLabel,
  onSelect,
  onClose,
  onOpenMenu,
}: TabItemProps) {
  const onAuxClick = (event: MouseEvent) => {
    if (event.button !== 1) return;
    event.preventDefault();
    onClose();
  };

  return (
    <div
      className={`group relative flex h-8 items-center rounded-full text-sm transition-colors duration-200 ease-out ${
        selected
          ? `bg-primary/15 text-chrome-neutral-100 ${active ? 'font-medium' : ''}`
          : active
            ? 'bg-surface-container-highest font-medium text-chrome-neutral-100 ring-1 ring-inset ring-chrome-neutral-700'
            : 'bg-surface-container text-chrome-neutral-300 hover:bg-surface-container-high hover:text-chrome-neutral-100'
      }`}
      onAuxClick={onAuxClick}
      onContextMenu={(event) => {
        event.preventDefault();
        onOpenMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <button
        type="button"
        aria-current={active ? 'page' : undefined}
        onClick={onSelect}
        className={`flex h-full min-w-0 flex-1 items-center gap-2 rounded-full ps-2.5 text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] ${
          active ? 'pe-8' : 'pe-3 group-focus-within:pe-8 group-hover:pe-8'
        }`}
      >
        <span className="shrink-0 *:h-5 *:w-5">{icon}</span>
        {playing && (
          <span role="img" aria-label={playingLabel} className="shrink-0 text-[var(--color-primary)]">
            <Volume2 className="h-3.5 w-3.5" />
          </span>
        )}
        <span dir="auto" className="min-w-0 flex-1 truncate">{label}</span>
        {selected && selectedLabel && <span className="sr-only">{selectedLabel}</span>}
      </button>
      <button
        type="button"
        aria-label={closeLabel}
        title={closeLabel}
        onClick={onClose}
        className={`absolute end-1 grid h-6 w-6 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-chrome-neutral-100/10 hover:text-chrome-neutral-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] group-hover:opacity-100 ${
          active ? '' : 'opacity-0 group-focus-within:opacity-100'
        }`}
      >
        <X className="h-3.5 w-3.5" />
      </button>
      {stackLineClass && (
        <span aria-hidden className={`pointer-events-none absolute inset-x-3 -bottom-1 h-0.5 rounded-full ${stackLineClass}`} />
      )}
    </div>
  );
}
