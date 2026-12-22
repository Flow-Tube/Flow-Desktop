import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { SETTINGS } from "../../lib/settings/schema";
import { useBoolPref } from "../../lib/usePreference";

interface MarqueeTextProps {
  children?: ReactNode;
  className?: string;
  as?: "span" | "div" | "h1" | "p";
  dir?: "auto" | "ltr" | "rtl";
}

const MIN_OVERFLOW_PX = 3;
const PIXELS_PER_SECOND = 32;

/**
 * Single-line text that gently scrolls when it overflows its container and the "Scrolling text"
 * preference is on; otherwise truncates cleanly with an ellipsis.
 */
export function MarqueeText({ children, className = "", as: Tag = "span", dir = "auto" }: MarqueeTextProps) {
  const [enabled] = useBoolPref(SETTINGS.SCROLLING_TEXT, true);
  const hostRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);

  useLayoutEffect(() => {
    if (!enabled) {
      setOverflow(0);
      return;
    }
    const host = hostRef.current;
    if (!host) return;

    const measure = () => {
      const contentWidth = contentRef.current ? contentRef.current.scrollWidth : host.scrollWidth;
      const delta = Math.ceil(contentWidth - host.clientWidth);
      setOverflow(delta > MIN_OVERFLOW_PX ? delta : 0);
    };
    measure();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [enabled, children]);

  const scrolling = enabled && overflow > 0;
  const duration = scrolling ? Math.max(4.5, Math.min(18, overflow / PIXELS_PER_SECOND + 3)) : 0;

  return (
    <Tag
      ref={hostRef as never}
      dir={dir}
      className={`block min-w-0 overflow-hidden whitespace-nowrap ${scrolling ? "flow-marquee-host" : "truncate"} ${className}`}
    >
      {scrolling ? (
        <span
          ref={contentRef}
          className="flow-marquee-track inline-block will-change-transform"
          style={
            {
              "--flow-marquee-offset": `-${overflow}px`,
              "--flow-marquee-duration": `${duration.toFixed(2)}s`,
            } as React.CSSProperties
          }
        >
          {children}
        </span>
      ) : (
        children
      )}
    </Tag>
  );
}
