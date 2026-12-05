import type { AnimeSeason, ChartEntry } from "../api/titles";
import { getString, type StringKey } from "../i18n/index";

export type ChartFormat = "all" | "tv" | "movie" | "other";

const SEASON_NAMES: Record<AnimeSeason, StringKey> = {
  WINTER: "titles_season_winter",
  SPRING: "titles_season_spring",
  SUMMER: "titles_season_summer",
  FALL: "titles_season_fall",
};

/** "Winter 2027". */
export function seasonLabel(season: AnimeSeason, year: number): string {
  return getString("titles_season_year", getString(SEASON_NAMES[season]), year);
}

/** The season before or after, as AniList counts them (December is next year's winter). */
export function stepSeason(season: AnimeSeason, year: number, direction: 1 | -1): { season: AnimeSeason; year: number } {
  const order: AnimeSeason[] = ["WINTER", "SPRING", "SUMMER", "FALL"];
  const index = order.indexOf(season) + direction;
  if (index < 0) return { season: "FALL", year: year - 1 };
  if (index >= order.length) return { season: "WINTER", year: year + 1 };
  return { season: order[index]!, year };
}

export function formatOf(entry: ChartEntry): Exclude<ChartFormat, "all"> {
  if (entry.format === "TV" || entry.format === "TV_SHORT") return "tv";
  if (entry.format === "MOVIE") return "movie";
  return "other";
}

/** "E9 · Sat 16:00" within the week, "E9 · 12 Jan" after it; null when nothing is scheduled. */
export function nextAiringLabel(entry: ChartEntry, now: number): string | null {
  if (entry.nextEpisode === null || entry.nextAt === null) return null;
  const at = new Date(entry.nextAt);
  const soon = entry.nextAt - now < 6.5 * 86_400_000;
  const when = soon
    ? at.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })
    : at.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return `E${entry.nextEpisode} · ${when}`;
}

/** The season named in the URL, or null for this season. */
export function readSeason(params: URLSearchParams): { season: AnimeSeason; year: number } | null {
  const season = params.get("season");
  const year = Number(params.get("year"));
  const known = season === "WINTER" || season === "SPRING" || season === "SUMMER" || season === "FALL";
  return known && Number.isInteger(year) && year >= 1940 && year <= 2100 ? { season, year } : null;
}
