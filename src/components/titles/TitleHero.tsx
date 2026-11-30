import type { ReactNode } from "react";

import { joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { useImageFallback } from "../../lib/useImageFallback";
import { TitlePoster } from "./TitlePosterCard";

interface TitleHeroProps {
  title: string;
  originalTitle: string;
  tagline: string;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  meta: Array<string | null | undefined | false>;
  genres: string[];
  cast: string[];
  note?: string | null;
  actions: ReactNode;
}

export function TitleHero({ title, originalTitle, tagline, overview, poster, backdrop, meta, genres, cast, note, actions }: TitleHeroProps) {
  const { src: backdropSrc, onError } = useImageFallback([backdrop]);
  return (
    <header className="relative w-full overflow-hidden bg-surface">
      {backdropSrc ? (
        <img
          src={backdropSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          onError={onError}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
        />
      ) : null}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-[var(--color-surface)]/70 to-[var(--color-surface)]"
      />
      <div className="relative mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-4 pb-8 pt-16 sm:flex-row sm:items-end sm:px-6 lg:px-8">
        <div className="w-40 shrink-0 sm:w-52 lg:w-60">
          <TitlePoster src={poster} alt={title} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
          <h1 dir="auto" className="text-3xl font-bold tracking-tight text-chrome-neutral-100 lg:text-5xl">{title}</h1>
          {originalTitle && originalTitle !== title ? (
            <p dir="auto" className="-mt-1 text-sm text-chrome-neutral-400">{originalTitle}</p>
          ) : null}
          <p className="text-sm tabular-nums text-chrome-neutral-300">{joinIsolated(meta)}</p>
          {genres.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {genres.map((genre) => (
                <span key={genre} dir="auto" className="rounded-full border border-chrome-neutral-800 px-3 py-1 text-xs text-chrome-neutral-300">
                  {genre}
                </span>
              ))}
            </div>
          ) : null}
          {tagline ? <p dir="auto" className="text-sm italic text-chrome-neutral-400">{tagline}</p> : null}
          {overview ? <p dir="auto" className="max-w-3xl text-sm leading-6 text-chrome-neutral-300">{overview}</p> : null}
          {cast.length > 0 ? (
            <p className="max-w-3xl text-sm text-chrome-neutral-400">
              <span className="text-chrome-neutral-500">{getString("titles_cast")} </span>
              {joinIsolated(cast, ", ")}
            </p>
          ) : null}
          {note ? <p className="text-sm font-medium text-chrome-neutral-200">{note}</p> : null}
          <div className="mt-1 flex flex-wrap items-center gap-2">{actions}</div>
        </div>
      </div>
    </header>
  );
}
