import { invokeBackend } from "./errors";
import type { ActivityPattern } from "./recap";
import type { TrackStatus } from "./titleTracker";

export type TitleKind = "movie" | "tv";

export interface TitleSummary {
  id: string;
  kind: TitleKind;
  tmdb: number;
  title: string;
  originalTitle: string;
  year: number | null;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  rating: number | null;
}

export interface AltTitle {
  lang: string;
  title: string;
}

export interface CastCredit {
  id: number;
  name: string;
  character: string;
  profile: string | null;
  /** Episodes they were in, for a show. */
  episodes: number | null;
}

export interface CrewCredit {
  id: number;
  name: string;
  job: string;
  department: string;
  profile: string | null;
}

export interface Company {
  id: number;
  name: string;
  logo: string | null;
}

/** People, artwork and facts TMDB has for a movie or show beyond its summary. */
export interface TitleExtras {
  cast: CastCredit[];
  crew: CrewCredit[];
  /** The title's logo in the viewer's language, English, or without text. */
  logo: string | null;
  /** A YouTube video id, played in the YouTube player. */
  trailer: { key: string; name: string } | null;
  companies: Company[];
  networks: Company[];
  spokenLanguages: string[];
  countries: string[];
  budget: number | null;
  revenue: number | null;
  collection: { id: number; name: string; poster: string | null; backdrop: string | null } | null;
  keywords: Array<{ id: number; name: string }>;
  /** Where the title can be watched in the content country (JustWatch data). */
  watch: WhereToWatch;
  similar: TitleSummary[];
  seasonCount: number | null;
  lastAirDate: string | null;
  voteCount: number | null;
}

/** A service a title is on. */
export interface WatchProvider {
  id: number;
  name: string;
  logo: string | null;
}

/** TMDB's where-to-watch tiers for the content country. */
export interface WhereToWatch {
  /** TMDB's watch page for the title. */
  link: string | null;
  stream: WatchProvider[];
  free: WatchProvider[];
  ads: WatchProvider[];
  rentOrBuy: WatchProvider[];
}

export interface MovieDetails extends TitleSummary, TitleExtras {
  tagline: string;
  releaseDate: string | null;
  /** When it opens in cinemas in the content country, which the calendar and reminders go by. */
  localRelease: string | null;
  runtimeMin: number | null;
  genres: string[];
  imdb: string | null;
  originalLanguage: string;
  originCountries: string[];
  titles: AltTitle[];
  certification: string | null;
  /** The rating is above the viewer's age limit. */
  aboveLimit: boolean;
  recommendations: TitleSummary[];
}

export interface SeasonSummary {
  number: number;
  name: string;
  episodeCount: number;
  airDate: string | null;
  poster: string | null;
}

export interface ShowDetails extends TitleSummary, TitleExtras {
  tagline: string;
  firstAirDate: string | null;
  status: string;
  genres: string[];
  imdb: string | null;
  originalLanguage: string;
  originCountries: string[];
  seasons: SeasonSummary[];
  titles: AltTitle[];
  certification: string | null;
  /** The rating is above the viewer's age limit. */
  aboveLimit: boolean;
  recommendations: TitleSummary[];
  episodeCount: number | null;
  nextEpisode: { season: number; episode: number; airDate: string | null } | null;
  tvdb: number | null;
  anime: boolean;
}

export interface Episode {
  id: string;
  number: number;
  name: string;
  overview: string;
  still: string | null;
  airDate: string | null;
  runtimeMin: number | null;
}

export interface Season {
  show: number;
  number: number;
  name: string;
  overview: string;
  poster: string | null;
  episodes: Episode[];
}

/** The sections of the Movies & TV page that come from TMDB lists. */
export type BrowseGroup = "highlights" | "movies" | "shows" | "world" | "streaming";

export interface TitleRow {
  key: string;
  /** A streaming service, or the title the row is like. */
  label: string | null;
  /** The key of the full list behind See all. */
  more: string | null;
  items: TitleSummary[];
}

export interface SearchPage {
  items: TitleSummary[];
  page: number;
  totalPages: number;
}

export interface BrowsePage extends SearchPage {
  label: string | null;
  /** `discover`: TMDB filters the whole list; `loaded`: only years and score, on loaded titles. */
  filtering: "discover" | "loaded";
  kinds: TitleKind[];
}

export type BrowseSort = "popularity" | "score" | "newest";

/** Filters on a See all list. */
export interface BrowseFilters {
  genres: number[];
  yearFrom: number | null;
  yearTo: number | null;
  minRating: number | null;
  minVotes: number | null;
  language: string | null;
  minRuntime: number | null;
  maxRuntime: number | null;
  sort: BrowseSort | null;
}

/** A tracked title: its status (the watchlist is Plan to watch), rating and notes. */
export interface LibraryEntry {
  id: string;
  kind: TitleKind;
  tmdb: number;
  title: string;
  year: number | null;
  poster: string | null;
  addedAt: number;
  status: TrackStatus;
  /** 1 to 10, half stars on five. */
  rating: number | null;
  notes: string | null;
  rewatches: number;
  startedAt: number | null;
  finishedAt: number | null;
  /** The viewer's own reminder choice; null follows the status. */
  remind: boolean | null;
  updatedAt: number;
}

export interface TitleProgress {
  mediaId: string;
  season: number | null;
  episode: number | null;
  positionMs: number;
  durationMs: number;
  watched: boolean;
  updatedAt: number;
  /** The viewer's own rating of this movie or episode, 1 to 10. */
  rating: number | null;
}

export function getTitlesStatus(): Promise<{ hasKey: boolean }> {
  return invokeBackend("titles_status");
}

export function getBrowseRows(group: BrowseGroup): Promise<TitleRow[]> {
  return invokeBackend("titles_browse", { group });
}

/** Continue watching and the rows like what was watched or saved lately. */
export function getForYouRows(): Promise<TitleRow[]> {
  return invokeBackend("titles_for_you");
}

export function getBrowsePage(key: string, page: number, filters: BrowseFilters | null = null): Promise<BrowsePage> {
  return invokeBackend("titles_browse_page", { key, page, filters });
}

export type TitleSearchKind = "all" | "movie" | "tv" | "anime" | "people";

export interface TitleSearchFilters {
  kind: TitleSearchKind;
  /** TMDB genre ids; any of them matches. */
  genres: number[];
  yearFrom: number | null;
  yearTo: number | null;
  /** 0 to 10. */
  minRating: number | null;
  /** ISO 639-1 original language. */
  language: string | null;
  /** TMDB: titles at least this many people rated. */
  minVotes: number | null;
  /** AniList formats (`TV`, `MOVIE`, `OVA`, `ONA`, `SPECIAL`, `TV_SHORT`). */
  formats: string[];
  /** AniList status: `RELEASING`, `FINISHED`, `NOT_YET_RELEASED`. */
  status: string | null;
  /** AniList season: `WINTER`, `SPRING`, `SUMMER`, `FALL`. */
  season: string | null;
  seasonYear: number | null;
  animeGenres: string[];
  /** `relevance`, `popularity`, `score` or `newest`. */
  sort: string | null;
}

export interface PersonSummary {
  id: number;
  name: string;
  department: string;
  profile: string | null;
  knownFor: string[];
}

/** A page of Movies & TV search results, shaped like the other paged lists. */
export interface TitleSearchPage extends SearchPage {
  people: PersonSummary[];
}

interface RawSearchResults {
  titles: TitleSummary[];
  people: PersonSummary[];
  page: number;
  totalPages: number;
}

export async function searchTitles(query: string, filters: TitleSearchFilters, page: number): Promise<TitleSearchPage> {
  const found = await invokeBackend<RawSearchResults>("titles_search", { query, filters, page });
  return { items: found.titles, people: found.people, page: found.page, totalPages: found.totalPages };
}

/** Titles and people while typing. */
export async function suggestTitles(query: string): Promise<{ titles: TitleSummary[]; people: PersonSummary[] }> {
  return invokeBackend<RawSearchResults>("titles_search_suggest", { query });
}

/** A TMDB genre and whether movies, shows or both use it. */
export interface TitleGenre {
  id: number;
  name: string;
  movie: boolean;
  tv: boolean;
}

export function getTitleGenres(): Promise<TitleGenre[]> {
  return invokeBackend<TitleGenre[]>("titles_genres");
}

export function getMovie(tmdb: number): Promise<MovieDetails> {
  return invokeBackend("titles_movie", { tmdb });
}

export function getShow(tmdb: number): Promise<ShowDetails> {
  return invokeBackend("titles_show", { tmdb });
}

export function getSeason(tmdb: number, season: number): Promise<Season> {
  return invokeBackend("titles_season", { tmdb, season });
}

export interface EpisodeRating {
  id: string;
  number: number;
  name: string;
  airDate: string | null;
  /** TMDB's average out of 10; null when nobody has rated it. */
  rating: number | null;
  votes: number;
}

export interface SeasonRatings {
  number: number;
  /** Weighted by votes. */
  average: number | null;
  episodes: EpisodeRating[];
}

/** Every aired episode's rating in the show's regular seasons. */
export function getEpisodeRatings(tmdb: number, seasons: number[]): Promise<SeasonRatings[]> {
  return invokeBackend("titles_episode_ratings", { tmdb, seasons });
}

/** A poster TMDB has for a movie or show. */
export interface PosterChoice {
  /** TMDB's image path, what a pick stores. */
  path: string;
  url: string;
  /** The language of its text; null for a poster without words. */
  language: string | null;
  votes: number;
}

/** Every poster TMDB has for a movie or show, most liked first. */
export function getPosterChoices(kind: TitleKind, tmdb: number): Promise<PosterChoice[]> {
  return invokeBackend("titles_poster_choices", { kind, tmdb });
}

/** The posters the viewer picked, as URLs by `kind:tmdb`. */
export function getPickedPosters(): Promise<Record<string, string>> {
  return invokeBackend("titles_picked_posters");
}

/** Picks a poster for a movie or show; `null` goes back to TMDB's own. */
export function pickPoster(kind: TitleKind, tmdb: number, path: string | null): Promise<void> {
  return invokeBackend("titles_pick_poster", { kind, tmdb, path });
}

/** What MyAnimeList says an anime episode is, when it isn't part of the main story. */
export type EpisodeFlag = "filler" | "recap";

/** A season's filler and recap episodes, by episode id; empty for a show that isn't anime. */
export function getEpisodeFlags(tmdb: number, season: number): Promise<Record<string, EpisodeFlag>> {
  return invokeBackend("titles_episode_flags", { tmdb, season });
}

export function getTitleLibrary(): Promise<LibraryEntry[]> {
  return invokeBackend("titles_library");
}

export function setTitleSaved(entry: LibraryEntry, saved: boolean): Promise<void> {
  return invokeBackend("titles_library_set", { entry, saved });
}

export function getTitleProgress(kind: TitleKind, tmdb: number): Promise<TitleProgress[]> {
  return invokeBackend("titles_progress", { kind, tmdb });
}

export function setTitlesWatched(ids: string[], watched: boolean): Promise<void> {
  return invokeBackend("titles_set_watched", { ids, watched });
}

/** Where the Movies & TV player got to; resolves to whether the title now counts as watched. */
export function saveTitleProgress(id: string, positionMs: number, durationMs: number): Promise<boolean> {
  return invokeBackend("titles_save_progress", { id, positionMs, durationMs });
}

export type AnimeRowKey = "trending" | "season" | "upcoming" | "popular" | "top";

export interface AnimeRowsUpdate {
  rows: Array<{ key: AnimeRowKey; items: TitleSummary[] }>;
  done: boolean;
}

export type CompanyKind = "company" | "network";

/** A studio's or TV network's header for its page. */
export interface CompanyPage {
  id: number;
  kind: CompanyKind;
  name: string;
  logo: string | null;
  /** An ISO 3166 country code. */
  country: string | null;
  headquarters: string | null;
  description: string | null;
  homepage: string | null;
  parent: { id: number; name: string } | null;
}

/** A card of the studios and franchises shelf. */
export interface Brand {
  kind: "company" | "network" | "collection";
  id: number;
  name: string;
  /** A studio's or network's logo. */
  logo: string | null;
  /** A collection's backdrop. */
  backdrop: string | null;
}

export function getBrands(): Promise<Brand[]> {
  return invokeBackend<Brand[]>("titles_brands");
}

export function getCompany(kind: CompanyKind, id: number): Promise<CompanyPage> {
  return invokeBackend<CompanyPage>("titles_company", { kind, id });
}

/** How many movies a studio has released, or shows a network has aired, by TMDB's count. */
export function getCompanyCount(kind: CompanyKind, id: number): Promise<number> {
  return invokeBackend<number>("titles_company_count", { kind, id });
}

/** One of the content country's movie ratings. */
export interface Certification {
  certification: string;
  meaning: string;
  order: number;
}

/** The content country's movie ratings, youngest first, for the age limit setting. */
export function getCertifications(): Promise<Certification[]> {
  return invokeBackend<Certification[]>("titles_certifications");
}

export type AnimeSeason = "WINTER" | "SPRING" | "SUMMER" | "FALL";

/** One anime of a season's chart. */
export interface ChartEntry {
  title: TitleSummary;
  /** AniList's format: TV, TV_SHORT, MOVIE, OVA, ONA, SPECIAL. */
  format: string | null;
  episodes: number | null;
  nextEpisode: number | null;
  /** When the next episode airs, in ms. */
  nextAt: number | null;
  studio: string | null;
}

export interface SeasonChart {
  season: AnimeSeason;
  year: number;
  entries: ChartEntry[];
  done: boolean;
}

/** A season's anime, most popular first; this season when none is named. Batches arrive as titles are matched. */
export async function getAnimeChart(season: AnimeSeason | null, year: number | null, onUpdate: (update: SeasonChart) => void): Promise<void> {
  const { Channel } = await import("@tauri-apps/api/core");
  const channel = new Channel<SeasonChart>();
  channel.onmessage = onUpdate;
  return invokeBackend("titles_anime_chart", { season, year, onUpdate: channel });
}

/** AniList's anime rows matched to TMDB titles; rows arrive one by one as they are matched. */
export async function getAnimeRows(onUpdate: (update: AnimeRowsUpdate) => void): Promise<void> {
  const { Channel } = await import("@tauri-apps/api/core");
  const channel = new Channel<AnimeRowsUpdate>();
  channel.onmessage = onUpdate;
  return invokeBackend("titles_anime_rows", { onUpdate: channel });
}

/** A character and their Japanese voice, from AniList. */
export interface AnimeCharacter {
  name: string;
  image: string | null;
  role: "MAIN" | "SUPPORTING" | "BACKGROUND" | string;
  voice: { id: number; name: string; native: string | null; image: string | null } | null;
}

/** What AniList adds to an anime's page. */
export interface AnimeDetails {
  anilist: number;
  mal: number | null;
  format: string | null;
  status: string | null;
  episodes: number | null;
  durationMin: number | null;
  season: string | null;
  seasonYear: number | null;
  source: string | null;
  /** 0 to 100. */
  score: number | null;
  popularity: number | null;
  studios: string[];
  tags: string[];
  characters: AnimeCharacter[];
  related: Array<{ relation: string; title: TitleSummary }>;
  url: string | null;
}

export interface VoiceRole {
  anilist: number;
  title: string;
  cover: string | null;
  year: number | null;
  format: string | null;
  character: string;
  characterImage: string | null;
  role: string;
}

/** A voice actor's page, from AniList. */
export interface AnilistStaff {
  id: number;
  name: string;
  native: string | null;
  alsoKnownAs: string[];
  image: string | null;
  biography: string;
  occupations: string[];
  born: string | null;
  died: string | null;
  age: number | null;
  homeTown: string | null;
  yearsActive: number[];
  roles: VoiceRole[];
  url: string | null;
}

/** `null` when the title isn't anime or AniList doesn't have it. */
export function getAnimeDetails(kind: TitleKind, tmdb: number): Promise<AnimeDetails | null> {
  return invokeBackend<AnimeDetails | null>("titles_anime_details", { kind, tmdb });
}

/** One entry of an anime's watch order. */
export interface OrderEntry {
  anilist: number;
  name: string;
  /** AniList's format: TV, MOVIE, OVA, ONA, SPECIAL, TV_SHORT. */
  format: string | null;
  year: number | null;
  /** A side story, not needed to follow the main story. */
  optional: boolean;
  /** The entry whose page this is. */
  current: boolean;
  /** Its TMDB title, when one matches. */
  title: TitleSummary | null;
}

/** An anime's prequels, sequels and side stories in watch order; empty when it has none. */
export function getAnimeWatchOrder(anilist: number): Promise<OrderEntry[]> {
  return invokeBackend<OrderEntry[]>("titles_anime_watch_order", { anilist });
}

export function getAnilistStaff(id: number): Promise<AnilistStaff> {
  return invokeBackend<AnilistStaff>("titles_anilist_staff", { id });
}

/** The TMDB title of an AniList entry, or `null` when TMDB doesn't have it. */
export function matchAnilistEntry(id: number): Promise<TitleSummary | null> {
  return invokeBackend<TitleSummary | null>("titles_match_anilist", { id });
}

/** A card on the continue watching shelf. */
export interface ContinueItem {
  /** The movie or episode to play. */
  mediaId: string;
  /** The movie, or the episode's show. */
  title: TitleSummary;
  season: number | null;
  episode: number | null;
  episodeName: string | null;
  still: string | null;
  runtimeMin: number | null;
  /** 0 for an episode not started yet. */
  positionMs: number;
  durationMs: number;
  /** The episode after the one last finished. */
  upNext: boolean;
  /** An up next episode that aired after the show was last watched. */
  new: boolean;
  /** The episode's season: its aired episodes, and how many are watched. */
  seasonProgress: { watched: number; aired: number } | null;
  updatedAt: number;
}

/** `skipFiller` moves a finished anime episode's next one past filler. */
export function getContinueWatching(skipFiller: boolean): Promise<ContinueItem[]> {
  return invokeBackend<ContinueItem[]>("titles_continue", { skipFiller });
}

export type CalendarEventKind = "movie" | "tv" | "anime";

/** One release on one day of the Movies & TV calendar. */
export interface CalendarEvent {
  id: string;
  kind: CalendarEventKind;
  title: TitleSummary;
  /** `YYYY-MM-DD`; for an exact time, its UTC day. */
  date: string;
  /** The exact airing time in ms, for anime. */
  at: number | null;
  season: number | null;
  episode: number | null;
  /** Plan to watch, Watching, or with a reminder. */
  mine: boolean;
  status: TrackStatus | null;
  remind: boolean;
}

export interface CalendarRange {
  events: CalendarEvent[];
  /** A source couldn't be read, so some releases may be missing. */
  incomplete: boolean;
}

/** What comes out from one day to another (`YYYY-MM-DD`, at most 62 days). */
export function getTitleCalendar(from: string, to: string): Promise<CalendarRange> {
  return invokeBackend<CalendarRange>("titles_calendar", { from, to });
}

/** The next episode of every show the viewer is Watching, last watched first. */
export function getUpNext(skipFiller: boolean): Promise<ContinueItem[]> {
  return invokeBackend<ContinueItem[]>("titles_up_next", { skipFiller });
}

/** Takes a title off the shelf until something of it is played again. */
export function dismissContinueWatching(kind: TitleKind, tmdb: number): Promise<void> {
  return invokeBackend<void>("titles_dismiss_continue", { kind, tmdb });
}

/** A slide at the top of the Movies & TV page. */
export interface HeroSlide extends TitleSummary {
  /** The full-size backdrop, for a hero as wide as a large window. */
  backdropLarge: string | null;
  logo: string | null;
  certification: string | null;
  genres: string[];
  runtimeMin: number | null;
  seasonCount: number | null;
  /** A show's first regular season, which Play starts when nothing was watched. */
  firstSeason: number | null;
  trailer: { key: string; name: string } | null;
}

export function getHeroSlides(): Promise<HeroSlide[]> {
  return invokeBackend<HeroSlide[]>("titles_hero");
}

/** A movie collection's parts, oldest first. */
export interface CollectionPage {
  id: number;
  name: string;
  overview: string;
  backdrop: string | null;
  parts: TitleSummary[];
}

export function getCollection(id: number): Promise<CollectionPage> {
  return invokeBackend<CollectionPage>("titles_collection", { id });
}

export interface PersonCredit {
  title: TitleSummary;
  /** `Acting`, or the crew department. */
  department: string;
  role: string;
  episodes: number | null;
  date: string | null;
}

/** A person's page from TMDB. */
export interface PersonPage {
  id: number;
  name: string;
  biography: string;
  birthday: string | null;
  deathday: string | null;
  placeOfBirth: string | null;
  knownForDepartment: string;
  alsoKnownAs: string[];
  profile: string | null;
  photos: string[];
  imdb: string | null;
  instagram: string | null;
  knownFor: TitleSummary[];
  credits: PersonCredit[];
}

export function getPerson(id: number): Promise<PersonPage> {
  return invokeBackend<PersonPage>("titles_person", { id });
}

/** Where an intro, recap or credits run, in the playing movie or episode. */
export interface SkipMark {
  kind: "intro" | "recap" | "credits";
  startMs: number;
  /** `null` runs to the end. */
  endMs: number | null;
}

export function getSkipMarks(id: string, durationMs: number | null): Promise<SkipMark[]> {
  return invokeBackend<SkipMark[]>("titles_skips", { id, durationMs });
}

/** A row of a Movies & TV recap ranking: a title, a person, a studio or a genre. */
export interface TitlesRanked {
  /** `title:m603`, `person:6384`, `company:420`, `network:49`; empty for a genre. */
  id: string;
  name: string;
  image: string | null;
  count: number;
  /** A rating, for the top-rated rows. */
  value: number | null;
}

export interface TitlesMoment {
  title: TitlesRanked;
  at: number;
  season: number | null;
  episode: number | null;
}

/** The Movies & TV part of Recap for one period. */
export interface TitlesRecap {
  /** Months with dated watches, newest first. */
  months: string[];
  activity: ActivityPattern;
  previousTotalMs: number | null;
  movies: number;
  episodes: number;
  shows: number;
  rewatches: number;
  busiestMonth: [string, number] | null;
  genres: TitlesRanked[];
  actors: TitlesRanked[];
  directors: TitlesRanked[];
  studios: TitlesRanked[];
  topTitles: TitlesRanked[];
  rewatched: TitlesRanked[];
  finished: TitlesRanked[];
  binge: { show: TitlesRanked; day: string; episodes: number } | null;
  first: TitlesMoment | null;
  last: TitlesMoment | null;
  /** Out of 10. */
  averageRating: number | null;
  rated: number;
  topRated: TitlesRanked[];
  differed: { title: TitlesRanked; yours: number; tmdb: number }[];
  /** The most watched title, with its backdrop and director (or a show's creator). */
  feature: { title: TitlesRanked; plays: number; backdrop: string | null; director: string | null } | null;
  /** Japanese animation, or a show the bundled anime map lists; `null` when there was none. */
  anime: TitlesAnime | null;
}

/** The anime part of a Movies & TV recap. A title's `count` is its episodes, `value` its minutes. */
export interface TitlesAnime {
  totalMs: number;
  episodes: number;
  titles: { title: TitlesRanked; original: string | null }[];
}

export function getTitlesRecap(period: string): Promise<TitlesRecap> {
  return invokeBackend<TitlesRecap>("titles_recap", { period });
}

/** The streaming services TMDB lists for the content country, in its order there. */
export function getTitleServices(): Promise<WatchProvider[]> {
  return invokeBackend<WatchProvider[]>("titles_services");
}
