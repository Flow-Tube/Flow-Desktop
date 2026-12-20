import { useRef, type ReactNode } from "react";
import { useIsPinned } from "../../lib/useIsPinned";

interface PinnedBarProps {
  children: ReactNode;
  className?: string;
}

/**
 * A bar that stays at the top of the page while it scrolls, with a line under it once it has
 * pinned. A sticky element only pins inside its parent, so it belongs directly in the page's root.
 */
export function PinnedBar({ children, className = "" }: PinnedBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const pinned = useIsPinned(ref);
  return (
    <div
      ref={ref}
      data-pinned={pinned}
      className={`sticky top-0 z-20 border-b bg-background transition-colors duration-200 ease-out ${
        pinned ? "border-outline-soft" : "border-transparent"
      } ${className}`}
    >
      {children}
    </div>
  );
}
