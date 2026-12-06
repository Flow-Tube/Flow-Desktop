import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";

import { TitleGrid } from "../components/titles/TitleGrid";
import { posterId, type PosterItem } from "../components/titles/TitlePosterCard";
import { TitlesLoading } from "../components/titles/TitleStates";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import type { ChartEntry } from "../lib/api/titles";
import { joinIsolated } from "../lib/direction";
import { getPlural, getString, type StringKey } from "../lib/i18n/index";
import { SETTINGS } from "../lib/settings/schema";
import { formatOf, nextAiringLabel, readSeason, seasonLabel, stepSeason, type ChartFormat } from "../lib/titles/animeChart";
import { useAnimeChart } from "../lib/titles/useAnimeChart";
import { useBoolPref } from "../lib/usePreference";
import { useTitlesStore } from "../store/useTitlesStore";
import { useHideWatchedRows } from "../lib/titles/hiddenTitles";

const FORMATS: Array<{ key: ChartFormat; label: StringKey }> = [
  { key: "all", label: "titles_anime_format_all" },
  { key: "tv", label: "titles_anime_format_tv" },
  { key: "movie", label: "titles_section_movies" },
  { key: "other", label: "titles_anime_format_other" },
];

const STEP =
  "grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-300 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** A season's anime from AniList, most popular first, with each one's next episode (2.4). */
export default function TitlesAnimeSeason() {
  const [params, setParams] = useSearchParams();
  const asked = readSeason(params);
  const format: ChartFormat = FORMATS.some((f) => f.key === params.get("format")) ? (params.get("format") as ChartFormat) : "all";
  const [enabled] = useBoolPref(SETTINGS.TITLES_ANILIST, true);
  const { chart, error, retry } = useAnimeChart(asked?.season ?? null, asked?.year ?? null, enabled);
  const library = useTitlesStore((s) => s.library);
  const savedIds = useMemo(() => new Set(library.map(posterId)), [library]);

  const shown = chart ?? (asked ? { ...asked, entries: [], done: false } : null);
  const entries = useMemo(() => (chart?.entries ?? []).filter((e) => format === "all" || formatOf(e) === format), [chart, format]);
  const byId = useMemo(() => new Map<string, ChartEntry>(entries.map((e) => [posterId(e.title), e])), [entries]);
  const now = Date.now();
  const items: PosterItem[] = entries.map((e) => ({ ...e.title, badge: nextAiringLabel(e, now) }));
  const hideWatched = useHideWatchedRows();

  const go = (direction: 1 | -1) => {
    if (!shown) return;
    const next = stepSeason(shown.season, shown.year, direction);
    setParams({ season: next.season, year: String(next.year), ...(format === "all" ? {} : { format }) }, { replace: true });
  };
  const setFormat = (next: ChartFormat) => {
    const query: Record<string, string> = asked ? { season: asked.season, year: String(asked.year) } : {};
    if (next !== "all") query.format = next;
    setParams(query, { replace: true });
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-3xl font-bold tracking-tight text-chrome-neutral-100">{getString("titles_anime_chart")}</h1>
            <p className="text-xs text-chrome-neutral-500">{getString("titles_anime_attribution")}</p>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" aria-label={getString("titles_anime_previous_season")} title={getString("titles_anime_previous_season")} onClick={() => go(-1)} disabled={!shown} className={STEP}>
              <ChevronLeft className="h-5 w-5 rtl:-scale-x-100" />
            </button>
            <h2 aria-live="polite" className="min-w-32 text-center text-lg font-semibold text-chrome-neutral-100">
              {shown ? seasonLabel(shown.season, shown.year) : " "}
            </h2>
            <button type="button" aria-label={getString("titles_anime_next_season")} title={getString("titles_anime_next_season")} onClick={() => go(1)} disabled={!shown} className={STEP}>
              <ChevronRight className="h-5 w-5 rtl:-scale-x-100" />
            </button>
          </div>
        </div>
        <div role="group" aria-label={getString("titles_anime_formats")} className="flex flex-wrap items-center gap-2">
          {FORMATS.map((f) => (
            <Chip key={f.key} active={format === f.key} aria-pressed={format === f.key} onClick={() => setFormat(f.key)}>
              {getString(f.label)}
            </Chip>
          ))}
        </div>
        {!enabled ? (
          <EmptyState icon={Sparkles} title={getString("titles_anime_chart_off")} />
        ) : error && !chart ? (
          <EmptyState icon={Sparkles} title={getString("titles_anime_chart_failed")}>
            <Button variant="tonal" onClick={retry}>
              {getString("retry")}
            </Button>
          </EmptyState>
        ) : !chart ? (
          <TitlesLoading rows={2} />
        ) : items.length === 0 && chart.done ? (
          <EmptyState icon={Sparkles} title={getString("titles_anime_chart_empty_title")} body={getString("titles_anime_chart_empty_body")} />
        ) : (
          <>
            <TitleGrid
              items={hideWatched.filter(items)}
              savedIds={savedIds}
              idOf={posterId}
              captionOf={(item) => {
                const entry = byId.get(posterId(item));
                return entry ? joinIsolated([entry.studio, entry.episodes ? getPlural("titles_episodes_count", entry.episodes) : null]) || null : null;
              }}
            />
            {chart.done ? null : <TitlesLoading rows={1} />}
          </>
        )}
      </div>
    </div>
  );
}
