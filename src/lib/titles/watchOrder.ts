import type { OrderEntry } from "../api/titles";
import { getString, type StringKey } from "../i18n/index";

const FORMATS: Record<string, StringKey> = {
  TV: "titles_format_tv",
  TV_SHORT: "titles_format_tv_short",
  MOVIE: "titles_format_movie",
  OVA: "titles_format_ova",
  ONA: "titles_format_ona",
  SPECIAL: "titles_format_special",
  MUSIC: "titles_format_music",
};

/** AniList's format as read: "TV", "Movie", "OVA"; null for one not known. */
export function formatLabel(format: string | null): string | null {
  return format && FORMATS[format] ? getString(FORMATS[format]) : null;
}

/** The main story's place in the order (1, 2, …), counting side stories as none. */
export function storyNumbers(entries: OrderEntry[]): Array<number | null> {
  let n = 0;
  return entries.map((entry) => (entry.optional ? null : ++n));
}
