import type { TitleDownloadProgress } from "../api/titleDownloads";
import { ownerIdOf } from "./diary";
import { jobFraction } from "./useTitleDownloadState";

/** How Movies & TV downloads sit in the dock, by YouTube's rules. */
export type TitleDockGroup =
  | { kind: "single"; job: TitleDownloadProgress }
  /** Two or more episodes of one show, such as a season. `season` is set when they share one. */
  | { kind: "show"; showId: string; title: string; poster: string | null; season: number | null; jobs: TitleDownloadProgress[] }
  | { kind: "batch"; jobs: TitleDownloadProgress[] };

export type TitleGroupState = "running" | "paused" | "done" | "failed";

const STILL_GOING = new Set(["queued", "searching", "downloading", "finishing", "paused"]);
const EPISODE = /^title:e\d+:(\d+):(\d+)$/;

export const isGoing = (job: TitleDownloadProgress) => STILL_GOING.has(job.status);

/** An episode download's season and episode number; null for a movie. */
export function episodeOf(job: TitleDownloadProgress): [number, number] | null {
  const match = EPISODE.exec(job.mediaId);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

/** Episodes still going first, then in season and episode order. */
function episodeOrder(a: TitleDownloadProgress, b: TitleDownloadProgress): number {
  const going = Number(isGoing(b)) - Number(isGoing(a));
  if (going !== 0) return going;
  const [as, ae] = episodeOf(a) ?? [0, 0];
  const [bs, be] = episodeOf(b) ?? [0, 0];
  return as - bs || ae - be;
}

/**
 * One card for one download, one card per show for two or more of its episodes, and one batch
 * card for everything else once there are two or more, the way the dock groups YouTube's.
 */
export function titleDockGroups(jobs: TitleDownloadProgress[]): TitleDockGroup[] {
  const byShow = new Map<string, TitleDownloadProgress[]>();
  for (const job of jobs) {
    if (!episodeOf(job)) continue;
    const showId = ownerIdOf(job.mediaId);
    byShow.set(showId, [...(byShow.get(showId) ?? []), job]);
  }
  const groups: TitleDockGroup[] = [];
  const loose: TitleDownloadProgress[] = [];
  for (const job of jobs) {
    const episodes = episodeOf(job) ? byShow.get(ownerIdOf(job.mediaId)) : undefined;
    if (!episodes || episodes.length < 2) loose.push(job);
  }
  for (const [showId, episodes] of byShow) {
    if (episodes.length < 2) continue;
    const seasons = new Set(episodes.map((job) => episodeOf(job)![0]));
    const first = episodes[0]!;
    groups.push({
      kind: "show",
      showId,
      title: first.title,
      poster: episodes.find((job) => job.poster)?.poster ?? null,
      season: seasons.size === 1 ? [...seasons][0]! : null,
      jobs: [...episodes].sort(episodeOrder),
    });
  }
  if (loose.length === 1) groups.push({ kind: "single", job: loose[0]! });
  else if (loose.length > 1) groups.push({ kind: "batch", jobs: [...loose].sort((a, b) => Number(isGoing(b)) - Number(isGoing(a))) });
  return groups;
}

/** A group's state, as the YouTube batch card reads it. */
export function titleGroupState(jobs: TitleDownloadProgress[]): TitleGroupState {
  const going = jobs.filter(isGoing);
  if (going.length === 0) return jobs.some((job) => job.status === "failed") ? "failed" : "done";
  return going.every((job) => job.status === "paused") ? "paused" : "running";
}

/** How far the whole group is, 0 to 1: finished and failed ones count as whole. */
export function titleGroupFraction(jobs: TitleDownloadProgress[]): number | null {
  if (jobs.length === 0) return null;
  return jobs.reduce((sum, job) => sum + (isGoing(job) ? jobFraction(job) ?? 0 : 1), 0) / jobs.length;
}

/** Downloads, on its Movies & TV filter, at a movie or show (`title:m…`, `title:t…`) when given. */
export function titleDownloadsPath(titleId: string | null): string {
  const params = new URLSearchParams({ filter: "titles" });
  if (titleId) params.set("title", titleId);
  return `/downloads?${params}`;
}
