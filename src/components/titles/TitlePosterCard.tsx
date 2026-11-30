import { Link } from "react-router-dom";
import { Bookmark, Film } from "lucide-react";

import type { TitleKind } from "../../lib/api/titles";
import { joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { hoverMotion } from "../../lib/platform";
import { useImageFallback } from "../../lib/useImageFallback";
import { titlePath } from "../../lib/titles/paths";

export interface PosterItem {
  kind: TitleKind;
  tmdb: number;
  title: string;
  year: number | null;
  poster: string | null;
  /** A short note over the poster, such as a source's "Ep 9 · Dub IT". */
  badge?: string | null;
}

/** One id per title across movies and shows, which TMDB numbers apart. */
export const posterId = (item: PosterItem) => `${item.kind}:${item.tmdb}`;

interface TitlePosterCardProps {
  item: PosterItem;
  saved?: boolean;
  /** How far into it the viewer got, 0 to 100, as a line along the poster's foot. */
  progress?: number;
}

export function TitlePoster({ src, alt, className = "" }: { src: string | null; alt: string; className?: string }) {
  const { src: displaySrc, onError } = useImageFallback([src]);
  return (
    <div className={`relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-surface-container-high ${className}`}>
      {displaySrc ? (
        <img src={displaySrc} alt={alt} loading="lazy" decoding="async" onError={onError} className="h-full w-full object-cover" />
      ) : (
        <div className="grid h-full w-full place-items-center text-chrome-neutral-500">
          <Film className="h-10 w-10" />
        </div>
      )}
    </div>
  );
}

/** A movie or show poster that opens its page. */
export function TitlePosterCard({ item, saved = false, progress = 0 }: TitlePosterCardProps) {
  const meta = joinIsolated([item.year ? String(item.year) : null, getString(item.kind === "movie" ? "titles_kind_movie" : "titles_kind_tv")]);
  return (
    <Link
      to={titlePath(item.kind, item.tmdb)}
      className="group flex min-w-0 flex-col gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="relative">
        <TitlePoster src={item.poster} alt={item.title} className={hoverMotion("transition-opacity duration-200 ease-out group-hover:opacity-90")} />
        {item.badge ? (
          <span className="absolute start-2 top-2 max-w-[calc(100%-3rem)] truncate rounded-full bg-chrome-black/75 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-chrome-white">
            {item.badge}
          </span>
        ) : null}
        {progress > 0 ? (
          <span className="absolute inset-x-0 bottom-0 h-1 overflow-hidden rounded-b-xl bg-chrome-white/30" aria-hidden="true">
            <span className="block h-full bg-primary" style={{ width: `${progress}%` }} />
          </span>
        ) : null}
        {saved && (
          <span
            className="absolute end-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-chrome-black/70 text-chrome-white"
            title={getString("titles_in_watchlist")}
          >
            <Bookmark className="h-4 w-4" fill="currentColor" />
          </span>
        )}
      </div>
      <div className="min-w-0 px-0.5">
        <p dir="auto" className="line-clamp-2 text-sm font-medium text-chrome-neutral-100 transition-colors duration-200 ease-out group-hover:text-chrome-neutral-50">
          {item.title}
        </p>
        <p className="mt-0.5 text-xs tabular-nums text-chrome-neutral-400">{meta}</p>
      </div>
    </Link>
  );
}
