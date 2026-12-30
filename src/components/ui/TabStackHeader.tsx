import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { RailTooltip } from './RailTooltip';

/** What a stack shows and does, in the side rail and in the bar. */
export type TabStackProps = {
  /** The stack's name, or the placeholder when it has none. */
  label: string;
  /** False while the stack has no name of its own, so the placeholder reads quieter. */
  named: boolean;
  count: number;
  /** The count in words, for screen readers and the tooltip. */
  countLabel: string;
  /** Classes for the coloured disc that carries the count. */
  discClass: string;
  expanded: boolean;
  /** The active tab is folded away inside this stack. */
  holdsActive: boolean;
  onToggle: () => void;
  onOpenMenu: (point: { x: number; y: number }) => void;
};

type TabStackHeaderProps = TabStackProps & {
  /** Icon only, with the name as a tooltip. */
  collapsed: boolean;
};

/** A tab stack's row in the side rail: its colour and count, its name, and a fold chevron. */
export function TabStackHeader({
  label,
  named,
  count,
  countLabel,
  discClass,
  expanded,
  holdsActive,
  collapsed,
  onToggle,
  onOpenMenu,
}: TabStackHeaderProps) {
  const [tooltipAnchor, setTooltipAnchor] = useState<DOMRect | null>(null);
  const showTooltip = (rect: DOMRect) => setTooltipAnchor(rect);

  return (
    <div
      className={`group relative mx-2 flex h-10 shrink-0 items-center rounded-full text-sm transition-colors duration-200 ease-out ${
        holdsActive && !expanded ? 'bg-surface-container-low' : ''
      } hover:bg-surface-container-low`}
      onContextMenu={(event) => {
        event.preventDefault();
        onOpenMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={`${label}, ${countLabel}`}
        onClick={() => {
          setTooltipAnchor(null);
          onToggle();
        }}
        onMouseEnter={collapsed ? (event) => showTooltip(event.currentTarget.getBoundingClientRect()) : undefined}
        onMouseLeave={collapsed ? () => setTooltipAnchor(null) : undefined}
        onFocus={collapsed ? (event) => showTooltip(event.currentTarget.getBoundingClientRect()) : undefined}
        onBlur={collapsed ? () => setTooltipAnchor(null) : undefined}
        className="flex h-full min-w-0 flex-1 items-center rounded-full text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
      >
        <span className="grid w-14 shrink-0 place-items-center">
          <span className={`grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums ${discClass}`}>
            {count}
          </span>
        </span>
        <span
          dir="auto"
          className={`sidebar-label min-w-0 flex-1 truncate font-semibold ${named ? 'text-chrome-neutral-100' : 'text-chrome-neutral-400'}`}
        >
          {label}
        </span>
        <ChevronDown
          aria-hidden
          className={`sidebar-label me-3 h-4 w-4 shrink-0 text-chrome-neutral-400 transition-transform duration-200 ease-out ${
            expanded ? '' : '-rotate-90 rtl:rotate-90'
          }`}
        />
      </button>
      {collapsed && tooltipAnchor && <RailTooltip label={`${label} · ${countLabel}`} anchor={tooltipAnchor} />}
    </div>
  );
}
