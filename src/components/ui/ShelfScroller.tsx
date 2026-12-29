import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getString } from '../../lib/i18n/index';
import { useHorizontalScroll } from '../../lib/useHorizontalScroll';

const NAV_BUTTON =
  'absolute z-20 grid h-10 w-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-chrome-neutral-800 bg-surface-container-high text-chrome-neutral-300 opacity-0 transition-colors duration-200 ease-out hover:bg-surface-container-highest hover:text-chrome-neutral-100 group-hover/shelfnav:opacity-100';

export interface ShelfScrollerProps {
  children: ReactNode;
  /** Classes for the scrolling element itself — gap, padding, snap, grid flow. */
  className?: string;
  /** Where the arrows sit, centred on this line; the middle of the shelf by default. */
  navTopClassName?: string;
  /** Called while less than a shelf width is left to scroll, for a shelf that renders more as it goes. */
  onNearEnd?: () => void;
}

/**
 * Horizontal shelf with the scroll-position-aware arrows, so every shelf in the
 * app navigates the same way instead of each one re-deriving the limits.
 */
export function ShelfScroller({ children, className = '', navTopClassName = 'top-1/2', onNearEnd }: ShelfScrollerProps) {
  const { scrollRef, canScrollLeft, canScrollRight, scrollByPage } = useHorizontalScroll<HTMLDivElement>({ onNearEnd });

  return (
    <div className="group/shelfnav relative w-full overflow-visible">
      {canScrollLeft && (
        <button
          type="button"
          onClick={() => scrollByPage(-1)}
          aria-label={getString('shelf_scroll_left')}
          className={`${NAV_BUTTON} ${navTopClassName} left-0 -ml-2 sm:-ml-4`}
        >
          <ChevronLeft size={20} strokeWidth={2.5} />
        </button>
      )}

      <div ref={scrollRef} className={`overflow-x-auto scroll-smooth ${className}`}>
        {children}
      </div>

      {canScrollRight && (
        <button
          type="button"
          onClick={() => scrollByPage(1)}
          aria-label={getString('shelf_scroll_right')}
          className={`${NAV_BUTTON} ${navTopClassName} right-0 -mr-2 sm:-mr-4`}
        >
          <ChevronRight size={20} strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}
