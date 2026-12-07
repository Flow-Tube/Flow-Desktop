/** TMDB's `YYYY-MM-DD` as a local calendar date, so it doesn't shift a day west of UTC. */
export function formatAirDate(date: string | null): string | null {
  const match = date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  if (!match) return null;
  const local = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(local.getTime()) ? null : local.toLocaleDateString(undefined, { dateStyle: "medium" });
}
