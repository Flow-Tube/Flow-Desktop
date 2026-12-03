import type { TitleFacts } from "../api/titleFacts";
import type { TitleKind } from "../api/titles";

/** A movie or show Pick for me can choose: a library entry or a list item. */
export interface PickCandidate {
  id: string;
  kind: TitleKind;
  tmdb: number;
  title: string;
  year: number | null;
  poster: string | null;
  addedAt: number;
}

export interface PickFilters {
  kind: TitleKind | null;
  /** Minutes; a show's usual episode for shows. */
  maxRuntime: number | null;
  genre: number | null;
  myServices: boolean;
  /** The first year of a decade, such as 1990. */
  decade: number | null;
}

export const NO_PICK_FILTERS: PickFilters = { kind: null, maxRuntime: null, genre: null, myServices: false, decade: null };

/** The runtime choices: a movie's length, or an episode's once only shows are wanted (Q11). */
export function runtimeChoices(kind: TitleKind | null): number[] {
  return kind === "tv" ? [30, 60] : [90, 120];
}

/** Whether a title passes the filters. A filter that needs facts drops titles whose facts are unknown. */
export function fits(item: PickCandidate, facts: TitleFacts | undefined, filters: PickFilters, mine: ReadonlySet<number>): boolean {
  if (filters.kind && item.kind !== filters.kind) return false;
  const year = item.year ?? facts?.year ?? null;
  if (filters.decade !== null && (year === null || year < filters.decade || year >= filters.decade + 10)) return false;
  const needsFacts = filters.maxRuntime !== null || filters.genre !== null || filters.myServices;
  if (!needsFacts) return true;
  if (!facts) return false;
  if (filters.maxRuntime !== null && (facts.runtime === null || facts.runtime > filters.maxRuntime)) return false;
  if (filters.genre !== null && !facts.genres.includes(filters.genre)) return false;
  if (filters.myServices && !facts.providers.some((id) => mine.has(id))) return false;
  return true;
}

/** One of `fitting` not picked yet this session, or null when every one has been. */
export function pickOne<T extends { id: string }>(fitting: readonly T[], picked: ReadonlySet<string>, random: () => number = Math.random): T | null {
  const fresh = fitting.filter((item) => !picked.has(item.id));
  if (fresh.length === 0) return null;
  return fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))] ?? null;
}

/** The decades the candidates come from, newest first. */
export function decadesOf(items: readonly PickCandidate[]): number[] {
  const decades = new Set(items.flatMap((item) => (item.year ? [Math.floor(item.year / 10) * 10] : [])));
  return [...decades].sort((a, b) => b - a);
}
