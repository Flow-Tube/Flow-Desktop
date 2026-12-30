import type { TabStackProps } from './TabStackHeader';

/** A tab stack's chip in the bar: its colour and count, then its name. A click folds its tabs away. */
export function TabBarStack({ label, named, count, countLabel, discClass, expanded, holdsActive, onToggle, onOpenMenu }: TabStackProps) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={`${label}, ${countLabel}`}
      title={`${label} · ${countLabel}`}
      onClick={onToggle}
      onContextMenu={(event) => {
        event.preventDefault();
        onOpenMenu({ x: event.clientX, y: event.clientY });
      }}
      className={`flex h-8 max-w-[180px] items-center gap-2 rounded-full ps-1.5 pe-3 text-sm font-semibold transition-colors duration-200 ease-out hover:bg-surface-container-high focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] ${
        holdsActive && !expanded ? 'bg-surface-container-high' : 'bg-surface-container-low'
      }`}
    >
      <span className={`grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1 text-xs tabular-nums ${discClass}`}>{count}</span>
      <span dir="auto" className={`min-w-0 truncate ${named ? 'text-chrome-neutral-100' : 'text-chrome-neutral-400'}`}>{label}</span>
    </button>
  );
}
