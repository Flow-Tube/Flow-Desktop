import type { TitleSearchFilters, TitleSearchKind } from "../api/titles";
import { profileStorage } from "../storage/profileStorage";
import { NO_FILTERS } from "./useTitleSearch";

const KEY = "flow_titles_search_filters";

type Stored = Partial<Record<TitleSearchKind, TitleSearchFilters>>;

function read(): Stored {
  try {
    const parsed: unknown = JSON.parse(profileStorage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Stored) : {};
  } catch {
    return {};
  }
}

/** The filters last used with a type, so they come back the next time it is picked. */
export function rememberedFilters(kind: TitleSearchKind): TitleSearchFilters {
  const stored = read()[kind];
  // Fields added later fall back to their defaults.
  return { ...NO_FILTERS, ...(stored ?? {}), kind };
}

export function rememberFilters(filters: TitleSearchFilters): void {
  try {
    profileStorage.setItem(KEY, JSON.stringify({ ...read(), [filters.kind]: filters }));
  } catch {
    // Remembering filters is a convenience; nothing breaks without it.
  }
}
