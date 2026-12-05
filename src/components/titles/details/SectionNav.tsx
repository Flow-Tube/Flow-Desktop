import { useEffect, useRef, useState } from "react";

import { getString } from "../../../lib/i18n/index";
import { useScrollContainer } from "../../../lib/useScrollContainer";

export interface DetailsSection {
  id: string;
  label: string;
}

function jump(id: string) {
  const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** Whether a sticky bar has reached the top, from a marker just above it scrolling out of view. */
function useStuck() {
  const marker = useRef<HTMLDivElement>(null);
  const scroller = useScrollContainer();
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const element = marker.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setStuck(!!entry && !entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0)),
      { root: scroller?.current ?? null },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [scroller]);
  return { marker, stuck };
}

/**
 * Links that scroll to each part of the page; everything stays on the one page. The bar starts in
 * the hero's fade, see-through, and takes the page's background once it sticks to the top.
 */
export function SectionNav({ sections }: { sections: DetailsSection[] }) {
  const { marker, stuck } = useStuck();
  if (sections.length < 2) return null;
  return (
    <>
      <div ref={marker} aria-hidden="true" className="-mt-[9vh] h-px" />
      <nav
        aria-label={getString("titles_sections")}
        className={`sticky top-0 z-20 -mt-px border-b transition-colors duration-200 ease-out ${stuck ? "border-outline-soft bg-background" : "border-transparent bg-transparent"}`}
      >
        <div className="hide-scrollbar mx-auto flex w-full max-w-[1600px] gap-1 overflow-x-auto px-4 py-2 sm:px-6 lg:px-8">
          {sections.map((section) => (
            <button
              key={section.id}
              type="button"
              onClick={() => jump(section.id)}
              className="shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium text-chrome-neutral-300 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {section.label}
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}
