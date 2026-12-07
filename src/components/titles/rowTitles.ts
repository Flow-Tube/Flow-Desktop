import type { TitleRow } from "../../lib/api/titles";
import { getString, type StringKey } from "../../lib/i18n/index";

/** Rows named after something: a streaming service, or the title they are like. */
const LABELLED: Record<string, StringKey> = {
  becauseWatched: "titles_row_because_watched",
  becauseSaved: "titles_row_because_saved",
};

const STREAMING = new Set(["netflix", "primeVideo", "disneyPlus", "hboMax", "appleTv", "hulu", "peacock", "crunchyroll"]);

const TITLES: Record<string, StringKey> = {
  trendingDay: "titles_row_trending_day",
  trending: "titles_row_trending",
  nowPlaying: "titles_row_now_playing",
  airingToday: "titles_row_airing_today",
  upcomingMovies: "titles_row_upcoming_movies",
  onTheAir: "titles_row_on_the_air",
  popularMovies: "titles_row_popular_movies",
  topRatedMovies: "titles_row_top_rated_movies",
  actionMovies: "titles_row_action_movies",
  comedyMovies: "titles_row_comedy_movies",
  thrillerMovies: "titles_row_thriller_movies",
  horrorMovies: "titles_row_horror_movies",
  scifiMovies: "titles_row_scifi_movies",
  fantasyMovies: "titles_row_fantasy_movies",
  romanceMovies: "titles_row_romance_movies",
  crimeMovies: "titles_row_crime_movies",
  animatedMovies: "titles_row_animated_movies",
  familyMovies: "titles_row_family_movies",
  documentaryMovies: "titles_row_documentary_movies",
  popularShows: "titles_row_popular_shows",
  topRatedShows: "titles_row_top_rated_shows",
  dramaShows: "titles_row_drama_shows",
  comedyShows: "titles_row_comedy_shows",
  crimeShows: "titles_row_crime_shows",
  scifiShows: "titles_row_scifi_shows",
  mysteryShows: "titles_row_mystery_shows",
  actionShows: "titles_row_action_shows",
  animatedShows: "titles_row_animated_shows",
  realityShows: "titles_row_reality_shows",
  documentaryShows: "titles_row_documentary_shows",
  kidsShows: "titles_row_kids_shows",
  koreanShows: "titles_row_korean_shows",
  koreanMovies: "titles_row_korean_movies",
  japaneseShows: "titles_row_japanese_shows",
  indianMovies: "titles_row_indian_movies",
  spanishShows: "titles_row_spanish_shows",
  turkishShows: "titles_row_turkish_shows",
  chineseShows: "titles_row_chinese_shows",
  britishShows: "titles_row_british_shows",
  frenchMovies: "titles_row_french_movies",
};

/** The title a row or its See all page shows; `null` for a key this version doesn't know. */
export function rowTitle(key: string, label: string | null): string | null {
  if (key.startsWith("similar:")) return label ? getString("titles_row_more_like", label) : null;
  if (key.startsWith("keyword:")) return label;
  if (LABELLED[key]) return label ? getString(LABELLED[key], label) : null;
  if (STREAMING.has(key)) return label ? getString("titles_row_on_service", label) : null;
  return TITLES[key] ? getString(TITLES[key]) : null;
}

export function titleOfRow(row: TitleRow): string | null {
  return rowTitle(row.key, row.label);
}
