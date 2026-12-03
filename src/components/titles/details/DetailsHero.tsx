import { useState, type ReactNode } from "react";

import { joinIsolated } from "../../../lib/direction";
import { getString } from "../../../lib/i18n/index";
import { useImageFallback } from "../../../lib/useImageFallback";

interface DetailsHeroProps {
  title: string;
  backdrop: string | null;
  logo: string | null;
  meta: Array<string | null | undefined | false>;
  genres: string[];
  tagline: string;
  overview: string;
  /** Who made it and what comes next, under the overview. */
  note: string | null;
  actions: ReactNode;
  /** Under the actions, such as the viewer's rating and notes. */
  tracker?: ReactNode;
}

const OVERVIEW_CLAMP = 260;

/** The top of a title's page: its backdrop across the window, its logo or name, facts and actions. */
export function DetailsHero({ title, backdrop, logo, meta, genres, tagline, overview, note, actions, tracker }: DetailsHeroProps) {
  const image = useImageFallback([backdrop ? backdrop.replace("/w1280/", "/original/") : null, backdrop]);
  const logoImage = useImageFallback([logo]);
  const [expanded, setExpanded] = useState(false);
  const long = overview.length > OVERVIEW_CLAMP;
  return (
    <header className="relative min-h-[min(70vh,640px)] w-full overflow-hidden bg-background title-hero-corner">
      {image.src ? (
        <img src={image.src} alt="" decoding="async" onError={image.onError} className="absolute inset-0 h-full w-full object-cover object-top" />
      ) : null}
      <div aria-hidden="true" className="title-hero-scrim absolute inset-0" />
      <div className="relative mx-auto flex min-h-[min(70vh,640px)] w-full max-w-[1600px] flex-col justify-end px-4 pb-[12vh] pt-24 sm:px-6 lg:px-8">
        <div className="flex max-w-2xl flex-col items-start gap-3">
          {logoImage.src ? (
            <img src={logoImage.src} alt={title} onError={logoImage.onError} className="h-auto max-h-28 w-auto max-w-[min(28rem,85%)] lg:max-h-36" />
          ) : (
            <h1 dir="auto" className="text-4xl font-bold tracking-tight text-chrome-white lg:text-5xl">{title}</h1>
          )}
          {logoImage.src ? <h1 className="sr-only">{title}</h1> : null}
          <p className="text-sm tabular-nums text-chrome-white/85">{joinIsolated([...meta, genres.length > 0 ? genres.slice(0, 3).join(", ") : null])}</p>
          {tagline ? <p dir="auto" className="text-sm italic text-chrome-white/70">{tagline}</p> : null}
          {overview ? (
            <p dir="auto" className={`text-sm leading-6 text-chrome-white/85 ${expanded ? "" : "line-clamp-3"}`}>
              {overview}
            </p>
          ) : null}
          {long ? (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              className="-mt-2 rounded text-sm font-semibold text-chrome-white transition-colors duration-200 ease-out hover:text-chrome-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {getString(expanded ? "titles_show_less" : "titles_show_more")}
            </button>
          ) : null}
          {note ? <p dir="auto" className="text-xs text-chrome-white/70">{note}</p> : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>
          {tracker}
        </div>
      </div>
    </header>
  );
}
