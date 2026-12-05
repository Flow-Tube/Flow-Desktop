/** Movies & TV pages, and a Movies & TV search, search Movies & TV; everywhere else YouTube. */
export function isTitlesSearchPlace(pathname: string, search: string): boolean {
  if (pathname === "/titles" || pathname.startsWith("/titles/") || pathname === "/library/titles") return true;
  return pathname === "/search" && new URLSearchParams(search).get("scope") === "titles";
}

/** The search page for the same words on the other side; one carried over from Movies & TV says so. */
export function scopeSwitchPath(query: string, to: "youtube" | "titles"): string {
  return `/search?q=${encodeURIComponent(query)}${to === "titles" ? "&scope=titles" : "&from=titles"}`;
}

/**
 * Whether a YouTube search may teach FlowNeuro. Words carried over from a Movies & TV search are a
 * movie's name, not an interest typed on the YouTube side; the next search typed there learns again.
 */
export function searchTeaches(search: string): boolean {
  return new URLSearchParams(search).get("from") !== "titles";
}
