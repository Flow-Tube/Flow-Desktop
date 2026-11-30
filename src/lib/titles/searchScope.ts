/** Movies & TV pages, and a Movies & TV search, search Movies & TV; everywhere else YouTube. */
export function isTitlesSearchPlace(pathname: string, search: string): boolean {
  if (pathname === "/titles" || pathname.startsWith("/titles/") || pathname === "/library/titles") return true;
  return pathname === "/search" && new URLSearchParams(search).get("scope") === "titles";
}
