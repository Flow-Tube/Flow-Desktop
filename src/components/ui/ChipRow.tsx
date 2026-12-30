import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { inlineSign } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { useHorizontalScroll } from "../../lib/useHorizontalScroll";

const ARROW =
  "absolute top-1/2 z-10 grid h-8 w-8 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-surface-container-high text-on-surface transition-colors duration-200 ease-out hover:bg-surface-container-highest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** Fades the chips out under an arrow, whatever the page behind them looks like. */
function edgeFade(left: boolean, right: boolean): string | undefined {
  if (!left && !right) return undefined;
  const start = left ? "transparent 32px, black 60px" : "black 0";
  const end = right ? "black calc(100% - 60px), transparent calc(100% - 32px)" : "black 100%";
  return `linear-gradient(to right, ${start}, ${end})`;
}

/** Chips on one line. Those that don't fit are reached with an arrow over each end that hides some. */
export function ChipRow({ children, className = "gap-3", wheelScrolls = false }: {
  children: ReactNode;
  className?: string;
  /** A mouse wheel over the row moves it sideways, for a row that no page scrolls under. */
  wheelScrolls?: boolean;
}) {
  const { scrollRef, canScrollLeft, canScrollRight, scrollByPage } = useHorizontalScroll<HTMLDivElement>({ watchWidth: true });
  const leftRef = useRef<HTMLButtonElement>(null);
  const rightRef = useRef<HTMLButtonElement>(null);
  const heldFocus = useRef(false);

  // An arrow goes away at its end of the row; the other one takes the keyboard focus it held.
  useLayoutEffect(() => {
    if (!heldFocus.current || document.activeElement !== document.body) return;
    heldFocus.current = false;
    (leftRef.current ?? rightRef.current)?.focus({ preventScroll: true });
  }, [canScrollLeft, canScrollRight]);

  const page = (direction: -1 | 1, button: HTMLButtonElement) => {
    heldFocus.current = document.activeElement === button;
    scrollByPage(direction);
  };

  const fade = edgeFade(canScrollLeft, canScrollRight);
  return (
    <div className="relative min-w-0 flex-1">
      {canScrollLeft && (
        <button
          ref={leftRef}
          type="button"
          aria-label={getString("shelf_scroll_left")}
          onClick={(event) => page(-1, event.currentTarget)}
          className={`${ARROW} left-0`}
        >
          <ChevronLeft size={18} />
        </button>
      )}
      {/* The padding, taken back by the margin, leaves room for a chip's focus ring. */}
      <div
        ref={scrollRef}
        onWheel={
          wheelScrolls
            ? (event) => {
                if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY * inlineSign();
              }
            : undefined
        }
        style={{ maskImage: fade, WebkitMaskImage: fade }}
        className={`-m-1 flex scroll-px-16 overflow-x-auto p-1 ${className}`}
      >
        {children}
      </div>
      {canScrollRight && (
        <button
          ref={rightRef}
          type="button"
          aria-label={getString("shelf_scroll_right")}
          onClick={(event) => page(1, event.currentTarget)}
          className={`${ARROW} right-0`}
        >
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
}
