import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { isRtl } from '../../lib/direction';
import { createFrameScheduler, type FrameScheduler } from '../../lib/frameScheduler';
import { getString } from '../../lib/i18n/index';
import { Chip } from '../ui/Chip';

interface CategoryChipsProps {
  categories: string[];
  activeCategory?: string;
  onCategoryChange?: (category: string) => void;
  sticky?: boolean;
  className?: string;
  /** Chips of their own before the categories, such as a toggle that isn't one of them. */
  leading?: ReactNode;
  /** Chips of their own after the categories, such as one that can share a category's name. */
  trailing?: ReactNode;
}

const SCROLL_BUTTON =
  'grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-full border border-outline-soft bg-surface-container-high text-chrome-neutral-300 transition-colors hover:bg-surface-container-highest hover:text-chrome-neutral-100';

export function CategoryChips({
  categories,
  activeCategory,
  onCategoryChange,
  sticky = true,
  className = '',
  leading = null,
  trailing = null,
}: CategoryChipsProps) {
  const [internalActive, setInternalActive] = useState(categories[0] || 'All');
  const active = activeCategory ?? internalActive;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const measure = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    const { scrollLeft, scrollWidth, clientWidth } = element;
    const travel = scrollWidth - clientWidth;
    if (travel <= 2) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const fromLeft = isRtl() ? scrollLeft + travel : scrollLeft;
    setCanScrollLeft(fromLeft > 2);
    setCanScrollRight(fromLeft < travel - 2);
  }, []);

  const schedulerRef = useRef<FrameScheduler | null>(null);
  if (schedulerRef.current === null) {
    schedulerRef.current = createFrameScheduler(() => measure());
  }
  const scheduler = schedulerRef.current;
  const scheduleMeasure = useCallback(() => scheduler.schedule(), [scheduler]);

  useEffect(() => () => scheduler.cancel(), [scheduler]);
  useEffect(scheduleMeasure);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleMeasure) : null;
    observer?.observe(element);
    return () => {
      element.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
      observer?.disconnect();
    };
  }, [scheduleMeasure]);

  const scrollByStep = (direction: -1 | 1) => {
    const element = scrollRef.current;
    if (!element) return;
    const step = Math.max(120, Math.round(element.clientWidth * 0.6));
    const nextLeft = element.scrollLeft + direction * step;
    if (typeof element.scrollTo === 'function') {
      element.scrollTo({ left: nextLeft, behavior: 'smooth' });
    } else {
      element.scrollLeft = nextLeft;
      measure();
    }
  };

  const handleChange = (category: string) => {
    setInternalActive(category);
    onCategoryChange?.(category);
  };

  return (
    <div
      className={`${sticky ? 'sticky top-0 z-30 border-b border-outline-soft bg-background px-4' : ''} flex items-center gap-2 py-3 ${className}`}
    >
      {canScrollLeft && (
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          aria-label={getString('shelf_scroll_left')}
          className={SCROLL_BUTTON}
        >
          <ChevronLeft size={16} className="rtl:-scale-x-100" />
        </button>
      )}
      <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto scroll-smooth">
        <div className="flex w-max gap-3">
          {leading}
          {categories.map((cat) => (
            <Chip
              key={cat}
              active={active === cat}
              onClick={() => handleChange(cat)}
            >
              {cat}
            </Chip>
          ))}
          {trailing}
        </div>
      </div>
      {canScrollRight && (
        <button
          type="button"
          onClick={() => scrollByStep(1)}
          aria-label={getString('shelf_scroll_right')}
          className={SCROLL_BUTTON}
        >
          <ChevronRight size={16} className="rtl:-scale-x-100" />
        </button>
      )}
    </div>
  );
}
