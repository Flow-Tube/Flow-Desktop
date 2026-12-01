import { Bookmark, BookmarkCheck, Clapperboard, Info, Play } from "lucide-react";
import { useNavigate } from "react-router-dom";

import type { HeroSlide } from "../../../lib/api/titles";
import { joinIsolated } from "../../../lib/direction";
import { getPlural, getString } from "../../../lib/i18n/index";
import { titlePath } from "../../../lib/titles/paths";
import { useImageFallback } from "../../../lib/useImageFallback";
import { Button } from "../../ui/Button";

const GENRES_SHOWN = 3;
const FOCUS = "focus-visible:ring-2 focus-visible:ring-primary";

interface HeroSlideViewProps {
  slide: HeroSlide;
  current: boolean;
  large: boolean;
  saved: boolean;
  play: { label: string; onPlay: () => void } | null;
  onToggleSaved: () => void;
  onTrailer: (() => void) | null;
}

function meta(slide: HeroSlide): string {
  return joinIsolated([
    getString(slide.kind === "movie" ? "titles_kind_movie" : "titles_kind_tv"),
    slide.year ? String(slide.year) : null,
    slide.certification,
    slide.runtimeMin ? getString("titles_runtime_minutes", slide.runtimeMin) : null,
    slide.seasonCount ? getPlural("titles_seasons_count", slide.seasonCount) : null,
    slide.rating ? `★ ${slide.rating.toFixed(1)}` : null,
    slide.genres.length > 0 ? slide.genres.slice(0, GENRES_SHOWN).join(", ") : null,
  ]);
}

/** One slide: the backdrop, the title's logo (or its name), a line of facts and the actions. */
export function HeroSlideView({ slide, current, large, saved, play, onToggleSaved, onTrailer }: HeroSlideViewProps) {
  const backdrop = useImageFallback(large ? [slide.backdropLarge, slide.backdrop] : [slide.backdrop]);
  const logo = useImageFallback([slide.logo]);
  const navigate = useNavigate();
  return (
    <div
      aria-roledescription="slide"
      aria-hidden={!current}
      inert={!current}
      className={`absolute inset-0 transition-opacity duration-300 ease-out motion-reduce:transition-none ${current ? "opacity-100" : "opacity-0"}`}
    >
      {backdrop.src ? (
        <img src={backdrop.src} alt="" decoding="async" onError={backdrop.onError} className="absolute inset-0 h-full w-full object-cover object-top" />
      ) : null}
      <div aria-hidden="true" className="title-hero-scrim absolute inset-0" />
      <div className="absolute inset-x-4 bottom-[30%] flex max-w-xl flex-col items-start gap-3 sm:inset-x-6 lg:inset-x-8">
        {logo.src ? (
          <img src={logo.src} alt={slide.title} onError={logo.onError} className="h-auto max-h-24 w-auto max-w-[min(26rem,85%)] lg:max-h-32" />
        ) : (
          <h2 dir="auto" className="text-4xl font-bold tracking-tight text-chrome-white lg:text-5xl">{slide.title}</h2>
        )}
        <p className="text-sm tabular-nums text-chrome-white/85">{meta(slide)}</p>
        {slide.overview ? <p dir="auto" className="line-clamp-2 text-sm leading-6 text-chrome-white/80 lg:line-clamp-3">{slide.overview}</p> : null}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {play ? (
            <Button type="button" onClick={play.onPlay} className={FOCUS}>
              <Play size={18} fill="currentColor" />
              {play.label}
            </Button>
          ) : null}
          <Button type="button" variant="tonal" onClick={() => navigate(titlePath(slide.kind, slide.tmdb))} className={FOCUS}>
            <Info size={18} />
            {getString("titles_more_info")}
          </Button>
          <Button
            type="button"
            variant="tonal"
            onClick={onToggleSaved}
            aria-pressed={saved}
            aria-label={getString(saved ? "titles_in_watchlist" : "titles_add_watchlist")}
            title={getString(saved ? "titles_in_watchlist" : "titles_add_watchlist")}
            className={`${FOCUS} w-10 px-0`}
          >
            {saved ? <BookmarkCheck className="h-[18px] w-[18px] shrink-0" /> : <Bookmark className="h-[18px] w-[18px] shrink-0" />}
          </Button>
          {onTrailer ? (
            <Button type="button" variant="tonal" onClick={onTrailer} className={FOCUS}>
              <Clapperboard size={18} />
              {getString("titles_trailer")}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
