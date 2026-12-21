import { useRef, type ReactNode } from "react";
import { useIsPinned } from "../../lib/useIsPinned";

interface PinnedBarProps {
  children: ReactNode;
  className?: string;
}

/**
 * A bar that stays at the top of the page while it scrolls, with a line under it once it has
 * pinned. A sticky element only pins inside its parent, so it belongs directly in the page's root.
 * It stays clear until it pins, so a bar that starts over a hero image doesn't cover it.
 */
export function PinnedBar({ children, className = "" }: PinnedBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const pinned = useIsPinned(ref);
  return (
    <div
      ref={ref}
      data-pinned={pinned}
      className={`sticky top-0 z-20 border-b transition-[border-color] duration-200 ease-out ${
        pinned ? "border-outline-soft bg-background" : "border-transparent"
      } ${className}`}
    >
      {children}
    </div>
  );
}
