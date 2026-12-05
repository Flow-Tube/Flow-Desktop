/**
 * Another size of a poster, to read its colour from. TMDB and AniList send their CORS header only
 * to requests that carry an Origin, and the card's own image loads without one; WebKit then hands
 * the colour reader that cached copy without the header and the read fails. A size the card never
 * loads always comes back with it.
 */
export function posterColorSample(src: string | null): string | null {
  if (!src) return null;
  const tmdb = src.match(/^(https:\/\/image\.tmdb\.org\/t\/p\/)([^/]+)(\/.+)$/);
  if (tmdb) return `${tmdb[1]}${tmdb[2] === "w92" ? "w154" : "w92"}${tmdb[3]}`;
  const anilist = src.match(/^(https:\/\/s4\.anilist\.co\/file\/anilistcdn\/media\/[a-z]+\/cover\/)([a-zA-Z]+)(\/.+)$/);
  if (anilist) return `${anilist[1]}${anilist[2] === "medium" ? "large" : "medium"}${anilist[3]}`;
  return src;
}
