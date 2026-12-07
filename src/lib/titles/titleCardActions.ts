import { getMovie, getShow, type ContinueItem, type TitleKind, type TitleSummary } from "../api/titles";
import { getString } from "../i18n/index";
import type { WatchRequest } from "../../store/useTitleWatchStore";
import { useTitlesStore } from "../../store/useTitlesStore";
import { moviePlay, showPlay, titlePlay } from "./titlePlay";

/** What a card knows about its title. */
export interface CardTitle {
  kind: TitleKind;
  tmdb: number;
  title: string;
  year: number | null;
  poster: string | null;
}

export const titleIdOf = (item: Pick<CardTitle, "kind" | "tmdb">) => `title:${item.kind === "movie" ? "m" : "t"}${item.tmdb}`;

/** A summary good enough for the watchlist, from what a card shows. */
export function cardSummary(item: CardTitle): TitleSummary {
  return { id: titleIdOf(item), kind: item.kind, tmdb: item.tmdb, title: item.title, originalTitle: item.title, year: item.year, overview: "", poster: item.poster, backdrop: null, rating: null };
}

export function tmdbLink(item: Pick<CardTitle, "kind" | "tmdb">): string {
  return `https://www.themoviedb.org/${item.kind}/${item.tmdb}`;
}

/** The card's Play label without asking anything: Resume or the next episode when continue watching has it. */
export function cardPlayLabel(item: CardTitle, shelf: ContinueItem | undefined): string {
  return titlePlay({ ...item, firstSeason: null }, shelf)?.label ?? getString("titles_play");
}

/** What Play starts: the shelf's episode when there is one, else the details page's rule (which loads the title). */
export async function cardPlayRequest(item: CardTitle, shelf: ContinueItem | undefined): Promise<WatchRequest | null> {
  if (shelf) return titlePlay({ ...item, firstSeason: null }, shelf)?.request ?? null;
  const store = useTitlesStore.getState();
  await store.loadProgress(item.kind, item.tmdb);
  const rows = useTitlesStore.getState().progress[`${item.kind}:${item.tmdb}`];
  if (item.kind === "movie") return moviePlay(item, rows).request;
  const show = await getShow(item.tmdb);
  return showPlay(show, rows)?.request ?? null;
}

/** The title's YouTube trailer, from its (cached) details. */
export async function cardTrailer(item: CardTitle): Promise<{ key: string; name: string } | null> {
  const details = item.kind === "movie" ? await getMovie(item.tmdb) : await getShow(item.tmdb);
  return details.trailer;
}
