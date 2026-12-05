import type { AnimeDetails, Company, CrewCredit, MovieDetails, ShowDetails } from "../api/titles";
import type { DetailPart, DetailRow } from "../../components/ui/DetailRows";
import { APP_LOCALE, getString, type StringKey } from "../i18n/index";
import { formatAirDate } from "./format";

const PEOPLE_SHOWN = 3;
const WRITING = new Set(["Screenplay", "Writer", "Teleplay", "Story", "Novel", "Original Story", "Comic Book"]);

type Fact = [StringKey, string | null | undefined] | [StringKey, DetailPart[]];

function names(crew: CrewCredit[], jobs: (job: string) => boolean): string | null {
  const unique = [...new Set(crew.filter((c) => jobs(c.job)).map((c) => c.name))];
  return unique.length > 0 ? unique.slice(0, PEOPLE_SHOWN).join(", ") : null;
}

/** People in these jobs, each linking to their page. */
function people(crew: CrewCredit[], jobs: (job: string) => boolean): DetailPart[] {
  const seen = new Set<number>();
  return crew
    .filter((c) => jobs(c.job) && !seen.has(c.id) && seen.add(c.id))
    .slice(0, PEOPLE_SHOWN)
    .map((c) => ({ text: c.name, to: `/titles/person/${c.id}` }));
}

function companies(list: Company[], kind: "company" | "network"): DetailPart[] {
  return list.slice(0, PEOPLE_SHOWN).map((c) => ({ text: c.name, to: `/titles/${kind}/${c.id}` }));
}

/** AniList's studio names, linked where TMDB lists a company of the same name. */
function animeStudios(studios: string[], known: Company[]): DetailPart[] {
  return studios.slice(0, PEOPLE_SHOWN).map((name) => {
    const match = known.find((c) => c.name.localeCompare(name, undefined, { sensitivity: "base" }) === 0);
    return match ? { text: name, to: `/titles/company/${match.id}` } : { text: name };
  });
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
  const rows: Fact[] = isShow(title)
    ? [
        ["titles_fact_status", title.status || null],
        ["titles_fact_created_by", people(title.crew, (job) => job === "Creator")],
        ["titles_fact_first_aired", formatAirDate(title.firstAirDate)],
        ["titles_fact_last_aired", title.status === "Ended" || title.status === "Canceled" ? formatAirDate(title.lastAirDate) : null],
        ["titles_fact_networks", companies(title.networks, "network")],
      ]
    : [
        ["titles_fact_directors", people(title.crew, (job) => job === "Director")],
        ["titles_fact_release", formatAirDate(title.releaseDate)],
        ["titles_fact_runtime", title.runtimeMin ? getString("titles_runtime_minutes", title.runtimeMin) : null],
      ];
  rows.push(
    ["titles_fact_writers", isShow(title) ? null : names(title.crew, (job) => WRITING.has(job))],
    ["titles_fact_music", names(title.crew, (job) => job === "Original Music Composer")],
    ["titles_fact_studios", anime?.studios.length ? animeStudios(anime.studios, title.companies) : companies(title.companies, "company")],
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
  );
  return rows.flatMap(([label, value]): DetailRow[] => {
    if (Array.isArray(value)) {
      return value.length > 0 ? [{ label: getString(label), value: value.map((part) => part.text).join(", "), parts: value }] : [];
    }
    return value ? [{ label: getString(label), value }] : [];
  });
}
