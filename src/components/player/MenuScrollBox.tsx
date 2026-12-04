import { useCallback, useRef, type ReactNode, type Ref } from "react";
import { ChevronDown } from "lucide-react";
import { getString } from "../../lib/i18n/index";
import { prefersReducedMotion } from "../../lib/motion";
import { useScrollEdges, type ScrollEdges } from "../../lib/useScrollEdges";

const FADE_TOP_PX = 20;
const FADE_BOTTOM_PX = 32;
/** One press shows most of a new page and keeps a row of the old one for context. */
const PAGE_FRACTION = 0.8;

/** Fades the edges that hide rows; a mask, so the rows fade into whatever the menu sits on. */
export function edgeFadeMask({ above, below }: ScrollEdges): string | undefined {
  if (!above && !below) return undefined;
  const top = above ? `transparent 0, #000 ${FADE_TOP_PX}px` : "#000 0";
  const bottom = below ? `#000 calc(100% - ${FADE_BOTTOM_PX}px), transparent 100%` : "#000 100%";
  return `linear-gradient(to bottom, ${top}, ${bottom})`;
}

/**
 * A player menu's scroll area that shows when it holds more than fits: the hidden edge fades, and
 * with `more` a chip at the bottom scrolls on by a page (#803).
 */
export function MenuScrollBox({
  ref,
  className,
  more = false,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  className: string;
  more?: boolean;
  children: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const setBox = useCallback(
    (node: HTMLDivElement | null) => {
      boxRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  const edges = useScrollEdges(boxRef);
  const mask = edgeFadeMask(edges);

  const scrollOn = () => {
    const box = boxRef.current;
    if (!box) return;
    box.scrollBy({ top: box.clientHeight * PAGE_FRACTION, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };

  return (
    <>
      <div ref={setBox} className={className} style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}>
        {children}
      </div>
      {more && edges.below && (
        <button
          type="button"
          onClick={scrollOn}
          aria-label={getString("player_menu_more_below")}
          className="absolute bottom-2.5 left-1/2 z-10 flex h-7 -translate-x-1/2 items-center gap-1 rounded-full bg-chrome-white/15 pe-3 ps-2 text-xs font-medium text-chrome-white transition-colors duration-200 ease-out hover:bg-chrome-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ChevronDown size={16} aria-hidden="true" />
          {getString("player_menu_more")}
        </button>
      )}
    </>
  );
}
