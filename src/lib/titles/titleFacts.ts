import type { AnimeDetails, CrewCredit, MovieDetails, ShowDetails } from "../api/titles";
import type { DetailRow } from "../../components/ui/DetailRows";
import { APP_LOCALE, getString, type StringKey } from "../i18n/index";
import { formatAirDate } from "./format";

const PEOPLE_SHOWN = 3;
const WRITING = new Set(["Screenplay", "Writer", "Teleplay", "Story", "Novel", "Original Story", "Comic Book"]);

function names(crew: CrewCredit[], jobs: (job: string) => boolean): string | null {
  const unique = [...new Set(crew.filter((c) => jobs(c.job)).map((c) => c.name))];
  return unique.length > 0 ? unique.slice(0, PEOPLE_SHOWN).join(", ") : null;
}

function list(values: string[]): string | null {
  return values.length > 0 ? values.slice(0, PEOPLE_SHOWN).join(", ") : null;
}

function languageName(code: string): string | null {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([APP_LOCALE], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function money(value: number | null): string | null {
  if (!value) return null;
  return new Intl.NumberFormat(APP_LOCALE, { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** AniList's enum words, as read in a sentence: `LIGHT_NOVEL` → "Light novel". */
export function enumWords(value: string | null): string | null {
  if (!value) return null;
  const words = value.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function isShow(title: MovieDetails | ShowDetails): title is ShowDetails {
  return title.kind === "tv";
}

/** The facts panel of a details page; facts nobody knows are left out. */
export function titleFacts(title: MovieDetails | ShowDetails, anime: AnimeDetails | null): DetailRow[] {
  const rows: Array<[StringKey, string | null | undefined]> = isShow(title)
    ? [
        ["titles_fact_status", title.status || null],
        ["titles_fact_created_by", names(title.crew, (job) => job === "Creator")],
        ["titles_fact_first_aired", formatAirDate(title.firstAirDate)],
        ["titles_fact_last_aired", title.status === "Ended" || title.status === "Canceled" ? formatAirDate(title.lastAirDate) : null],
        ["titles_fact_networks", list(title.networks.map((n) => n.name))],
      ]
    : [
        ["titles_fact_directors", names(title.crew, (job) => job === "Director")],
        ["titles_fact_release", formatAirDate(title.releaseDate)],
        ["titles_fact_runtime", title.runtimeMin ? getString("titles_runtime_minutes", title.runtimeMin) : null],
      ];
  rows.push(
    ["titles_fact_writers", isShow(title) ? null : names(title.crew, (job) => WRITING.has(job))],
    ["titles_fact_music", names(title.crew, (job) => job === "Original Music Composer")],
    ["titles_fact_studios", list(anime?.studios.length ? anime.studios : title.companies.map((c) => c.name))],
    ["titles_fact_original_title", title.originalTitle && title.originalTitle !== title.title ? title.originalTitle : null],
    ["titles_fact_original_language", languageName(title.originalLanguage)],
    ["titles_fact_languages", list(title.spokenLanguages)],
    ["titles_fact_countries", list(title.countries)],
    ["titles_fact_budget", money(title.budget)],
    ["titles_fact_revenue", money(title.revenue)],
    [
      "titles_fact_tmdb_score",
      title.rating && title.voteCount
        ? getString("titles_fact_tmdb_score_value", title.rating.toFixed(1), new Intl.NumberFormat(APP_LOCALE).format(title.voteCount))
        : null,
    ],
    ["titles_fact_anilist_score", anime?.score ? `${anime.score}%` : null],
    ["titles_fact_format", enumWords(anime?.format ?? null)],
    ["titles_fact_source", enumWords(anime?.source ?? null)],
    ["titles_fact_season", anime?.season && anime.seasonYear ? `${enumWords(anime.season)} ${anime.seasonYear}` : null],
    ["titles_fact_stream_on", list(title.providers.map((p) => p.name))],
  );
  return rows.filter((row): row is [StringKey, string] => !!row[1]).map(([label, value]) => ({ label: getString(label), value }));
}
