import type { CSSProperties, ReactNode } from "react";

import { RollingNumber } from "./RollingNumber";

/** When a part enters, in ms after its page appears. */
export const at = (delay: number) => ({ "--story-delay": `${delay}ms` }) as CSSProperties;

/** Rises out of a mask, on its own line. */
export function Reveal({ delay, className = "", children }: { delay: number; className?: string; children: ReactNode }) {
  return (
    <span className={`story-reveal ${className}`}>
      <span style={at(delay)}>{children}</span>
    </span>
  );
}

/** A short tracked label: what a figure or a list is. */
export const Label = ({ delay, children }: { delay: number; children: ReactNode }) => (
  <Reveal delay={delay} className="story-label text-on-surface-variant">
    {children}
  </Reveal>
);

type Size = "hero" | "xl" | "l" | "m";

/** A condensed, upper-case headline. Names get `dir="auto"` from the caller's `name`. */
export function Headline({ delay, size = "l", name = false, children }: { delay: number; size?: Size; name?: boolean; children: ReactNode }) {
  return (
    <Reveal delay={delay} className={`story-headline story-size-${size} text-on-surface`}>
      <span dir={name ? "auto" : undefined} className="line-clamp-3">
        {children}
      </span>
    </Reveal>
  );
}

/** How long after its line appears a figure's digits start to roll. */
const ROLL_AFTER_MS = 60;

/** Text and numbers roll their digits into place; anything else is shown as it is. */
const rolled = (value: ReactNode, delay: number) =>
  typeof value === "string" || typeof value === "number" ? <RollingNumber text={String(value)} delay={delay + ROLL_AFTER_MS} /> : value;

/** A figure in the condensed face, with an optional smaller unit after it. */
export function Figure({ delay, size = "xl", unit, children }: { delay: number; size?: Size; unit?: string; children: ReactNode }) {
  return (
    <Reveal delay={delay} className={`story-figure story-size-${size} text-on-surface`}>
      <span className="flex flex-wrap items-baseline gap-x-[0.18em]">
        <span>{rolled(children, delay)}</span>
        {unit && <span className="text-[0.42em] font-semibold text-on-surface-variant">{unit}</span>}
      </span>
    </Reveal>
  );
}

/** A line of plain text under a headline, in the app's own face. */
export const Body = ({ delay, children }: { delay: number; children: ReactNode }) => (
  <Reveal delay={delay} className="text-lg text-on-surface-variant md:text-xl">
    {children}
  </Reveal>
);

/** A hairline that draws from the start side. */
export const Rule = ({ delay, className = "" }: { delay: number; className?: string }) => (
  <i className={`story-rule story-draw ${className}`} style={at(delay)} />
);

/** Today's rounded tile, figure over label; `strong` takes the page's accent. */
export function StoryTile({ delay, value, label, strong = false }: { delay: number; value: ReactNode; label: string; strong?: boolean }) {
  return (
    <Reveal delay={delay}>
      <span className={`flex min-w-36 flex-col gap-1.5 rounded-3xl px-6 pb-4 pt-5 text-start ${strong ? "bg-primary text-on-primary" : "bg-surface-container-high text-on-surface"}`}>
        <span className="story-figure story-size-m">{rolled(value, delay)}</span>
        <span className={`story-label ${strong ? "text-on-primary" : "text-on-surface-variant"}`}>{label}</span>
      </span>
    </Reveal>
  );
}

/** Today's chip; the first of a row is filled with the accent. */
export function StoryChip({ delay, strong = false, children }: { delay: number; strong?: boolean; children: ReactNode }) {
  return (
    <Reveal delay={delay}>
      <span
        dir="auto"
        className={`story-headline inline-block rounded-full ${strong ? "bg-primary px-8 pb-2.5 pt-3 text-[clamp(2rem,6.5vmin,3.75rem)] text-on-primary" : "bg-surface-container-high px-6 pb-2 pt-2.5 text-[clamp(1.25rem,3.6vmin,2rem)] text-on-surface"}`}
      >
        {children}
      </span>
    </Reveal>
  );
}

/** Two columns, stacked when narrow: a picture or chart takes its own width on the `media` side, words the rest. */
export const Split = ({ media = "start", children }: { media?: "start" | "end"; children: ReactNode }) => (
  <div
    className={`grid w-full items-center gap-x-[7vmin] gap-y-8 text-start ${media === "start" ? "md:grid-cols-[auto_minmax(0,1fr)]" : "md:grid-cols-[minmax(0,1fr)_auto]"}`}
  >
    {children}
  </div>
);

/** A column of words, centred or on the start side. */
export const Column = ({ centered = false, children }: { centered?: boolean; children: ReactNode }) => (
  <div className={`flex min-w-0 flex-col gap-4 ${centered ? "items-center text-center" : "items-start text-start"}`}>{children}</div>
);
