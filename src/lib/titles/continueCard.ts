import type { ContinueItem } from "../api/titles";
import { joinIsolated } from "../direction";
import { getString } from "../i18n/index";

/** "S2 E1", for an episode. */
export function episodeLabel(item: Pick<ContinueItem, "season" | "episode">): string | null {
  return item.season !== null && item.episode !== null ? getString("titles_episode_short", item.season, item.episode) : null;
}

/** The line under the title: the episode and its name (left out to avoid a spoiler), or a movie's year. */
export function continueLine(item: ContinueItem, hideName = false): string {
  const episode = episodeLabel(item);
  if (episode) return joinIsolated([episode, hideName ? null : item.episodeName]);
  return joinIsolated([item.title.year ? String(item.title.year) : null, getString("titles_kind_movie")]);
}

/** How much is left, rounded up to the minute; `null` when the length isn't known. */
export function timeLeft(item: Pick<ContinueItem, "positionMs" | "durationMs">): string | null {
  if (item.durationMs <= 0) return null;
  const minutes = Math.max(1, Math.ceil((item.durationMs - item.positionMs) / 60_000));
  return minutes >= 60
    ? getString("titles_continue_left_hours", Math.floor(minutes / 60), minutes % 60)
    : getString("titles_continue_left_minutes", minutes);
}

export function progressPercent(item: Pick<ContinueItem, "positionMs" | "durationMs">): number {
  return item.durationMs > 0 ? Math.min(100, Math.max(0, (item.positionMs / item.durationMs) * 100)) : 0;
}

/** "4 of 10 in season 2", for an episode of a regular season. */
export function seasonProgressLine(item: Pick<ContinueItem, "season" | "seasonProgress">): string | null {
  if (item.season === null || !item.seasonProgress) return null;
  return getString("titles_season_progress", item.seasonProgress.watched, item.seasonProgress.aired, item.season);
}
