import type { ImportSource } from "../../../lib/api/titleImports";
import { getString, type StringKey } from "../../../lib/i18n/index";

const NAMES: Record<ImportSource, StringKey> = {
  letterboxd: "titles_import_source_letterboxd",
  imdb: "titles_import_source_imdb",
  trakt: "titles_import_source_trakt",
  simkl: "titles_import_source_simkl",
  mal: "titles_import_source_mal",
};

export function importSourceName(source: ImportSource): string {
  return getString(NAMES[source] ?? "titles_import_source_other");
}

/** The apps an import can come from, with what to export there. */
export const IMPORT_HOW_TO: { source: ImportSource; how: StringKey }[] = [
  { source: "letterboxd", how: "titles_import_how_letterboxd" },
  { source: "imdb", how: "titles_import_how_imdb" },
  { source: "trakt", how: "titles_import_how_trakt" },
  { source: "simkl", how: "titles_import_how_simkl" },
  { source: "mal", how: "titles_import_how_mal" },
];
