import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";

import type { HeroSlide } from "../../../lib/api/titles";
import { inlineSign } from "../../../lib/direction";
import { getString } from "../../../lib/i18n/index";
import { titlePlay } from "../../../lib/titles/titlePlay";
import { useHeroSlides } from "../../../lib/titles/useTitles";
import { useOpenTrailer } from "../../../lib/titles/useOpenTrailer";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { useTitleWatchStore } from "../../../store/useTitleWatchStore";
import { HeroSlideView } from "./HeroSlideView";
import { useHideWatchedRows } from "../../../lib/titles/hiddenTitles";

const SLIDE_MS = 8_000;
/** A backdrop drawn wider than this, in device pixels, loads the full-size file. */
const LARGE_BACKDROP_PX = 1600;

const CONTROL =
  "grid h-9 w-9 place-items-center rounded-full bg-chrome-black/55 text-chrome-white transition-colors duration-200 ease-out hover:bg-chrome-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function useDocumentHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.visibilityState === "hidden");
  useEffect(() => {
    const update = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return hidden;
}

/** Slides worth drawing: the one shown and its neighbours, so a change can fade and starts loaded. */
function near(index: number, current: number, count: number): boolean {
  const distance = Math.abs(index - current);
  return distance <= 1 || distance === count - 1;
}

function Carousel({ slides }: { slides: HeroSlide[] }) {
  const [current, setCurrent] = useState(0);
  const [stopped, setStopped] = useState(prefersReducedMotion);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const hidden = useDocumentHidden();
  const continueItems = useTitlesStore((s) => s.continueItems);
  const watch = useTitleWatchStore((s) => s.watch);
  const openTrailer = useOpenTrailer();
  const large = window.innerWidth * window.devicePixelRatio > LARGE_BACKDROP_PX;
  const paused = stopped || hovered || focused || hidden;
  const count = slides.length;

  const go = useCallback((step: number) => setCurrent((index) => (index + step + count) % count), [count]);
  const shelf = useMemo(() => new Map((continueItems ?? []).map((item) => [item.title.id, item])), [continueItems]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    // "Next" is the reading direction: right in English, left in Arabic.
    go((event.key === "ArrowRight" ? 1 : -1) * inlineSign());
    event.preventDefault();
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label={getString("titles_hero_label")}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      onKeyDown={onKeyDown}
      className="relative h-[min(80vh,760px)] min-h-[520px] w-full overflow-hidden bg-background title-hero-corner"
    >
      {slides.map((slide, index) =>
        near(index, current, count) ? (
          <HeroSlideView
            key={slide.id}
            slide={slide}
            current={index === current}
            large={large}
            play={(() => {
              const play = titlePlay(slide, shelf.get(slide.id));
              return play ? { label: play.label, onPlay: () => watch(play.request) } : null;
            })()}
            onTrailer={slide.trailer ? () => openTrailer(slide.trailer!, slide.title) : null}
          />
        ) : null,
      )}
      {count > 1 ? (
        <>
          <div className="absolute end-4 top-4 flex gap-2 sm:end-6 lg:end-8">
            <button type="button" onClick={() => go(-1)} aria-label={getString("titles_hero_previous")} title={getString("titles_hero_previous")} className={CONTROL}>
              <ChevronLeft size={20} className="rtl:-scale-x-100" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label={getString("titles_hero_next")} title={getString("titles_hero_next")} className={CONTROL}>
              <ChevronRight size={20} className="rtl:-scale-x-100" />
            </button>
          </div>
          <div className="absolute bottom-[30%] end-4 flex items-center gap-1.5 sm:end-6 lg:end-8">
            {slides.map((slide, index) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => setCurrent(index)}
                aria-label={getString("titles_hero_slide", index + 1, count, slide.title)}
                aria-current={index === current}
                className="group grid h-6 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className={`block h-1 overflow-hidden rounded-full bg-chrome-white/35 transition-[width] duration-200 ease-out group-hover:bg-chrome-white/55 ${index === current ? "w-10" : "w-5"}`}>
                  {index === current ? (
                    <span
                      key={`${current}:${stopped}`}
                      data-paused={paused}
                      onAnimationEnd={() => go(1)}
                      style={{ ["--title-hero-ms" as string]: `${SLIDE_MS}ms` }}
                      className={`block h-full bg-chrome-white ${stopped ? "" : "title-hero-progress"}`}
                    />
                  ) : null}
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setStopped((value) => !value)}
              aria-label={getString(stopped ? "titles_hero_resume" : "titles_hero_pause")}
              title={getString(stopped ? "titles_hero_resume" : "titles_hero_pause")}
              className={`${CONTROL} ms-2 h-8 w-8`}
            >
              {stopped ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

/**
 * This week's trending movies and shows, large, at the top of the Movies & TV page. Changes slide
 * on its own unless paused, hovered, focused, hidden or with reduced motion; a failure hides it.
 */
export function TitlesHero() {
  const hero = useHeroSlides();
  const { filter } = useHideWatchedRows();
  // Hide watched leaves finished titles out, but never the whole hero.
  const kept = hero.data ? filter(hero.data) : null;
  const slides = kept && kept.length > 0 ? kept : hero.data;
  if (slides && slides.length > 0) return <Carousel slides={slides} />;
  if (hero.loading) return <div aria-hidden="true" className="h-[min(80vh,760px)] min-h-[520px] w-full animate-pulse bg-surface-container-low" />;
  return null;
}
