import type { TitlesRecap } from "../api/titles";
import type { StoryStageKind } from "./storyStage";

/** A scene of the Movies & TV story. Each one appears only when the period has something for it. */
export type TitlesScene =
  | "opening"
  | "feature"
  | "binge"
  | "genres"
  | "starring"
  | "studios"
  | "showtimes"
  | "anime"
  | "animeTop"
  | "days"
  | "scenes"
  | "encore"
  | "critics"
  | "wrap";

/** A binge is a scene from this many episodes in a day. */
const MIN_BINGE = 3;
const MIN_GENRES = 2;
const MIN_ACTORS = 3;
const MIN_STUDIOS = 2;
const MIN_STREAK = 2;
const MIN_RATED = 3;
/** Anime earns its own scenes at this share of the time, or this many episodes (Q7). */
const ANIME_SHARE = 0.1;
const ANIME_EPISODES = 6;

/** Whether anime was a real part of the period, not one stray episode. */
export function animeCounts(recap: TitlesRecap): boolean {
  const { anime, activity } = recap;
  if (!anime) return false;
  return anime.episodes >= ANIME_EPISODES || (activity.totalMs > 0 && anime.totalMs >= activity.totalMs * ANIME_SHARE);
}

export function titlesScenes(recap: TitlesRecap): TitlesScene[] {
  const { activity, first, last } = recap;
  const anime = animeCounts(recap);
  const earned: [TitlesScene, boolean][] = [
    ["opening", true],
    ["feature", recap.feature !== null],
    ["binge", (recap.binge?.episodes ?? 0) >= MIN_BINGE],
    ["genres", recap.genres.length >= MIN_GENRES],
    ["starring", recap.actors.length >= MIN_ACTORS],
    ["studios", recap.studios.length >= MIN_STUDIOS],
    ["showtimes", activity.hourCounts.some((count) => count > 0)],
    ["anime", anime],
    ["animeTop", anime && (recap.anime?.titles.length ?? 0) >= 2],
    ["days", activity.longestStreak >= MIN_STREAK],
    ["scenes", first !== null && last !== null && first.at !== last.at],
    ["encore", recap.rewatched.length > 0 || recap.finished.length > 0],
    ["critics", recap.rated >= MIN_RATED],
    ["wrap", true],
  ];
  return earned.filter(([, shown]) => shown).map(([scene]) => scene);
}

export const titlesSceneStage = (scene: TitlesScene): StoryStageKind => (scene === "anime" || scene === "animeTop" ? "anime" : "cinema");

/** The artwork a cinema scene is lit by: the feature's backdrop where it has one, else its poster. */
export function titlesSceneArt(scene: TitlesScene, recap: TitlesRecap): string | null {
  const feature = recap.feature ? (recap.feature.backdrop ?? recap.feature.title.image) : null;
  switch (scene) {
    case "opening":
    case "feature":
    case "wrap":
      return feature;
    case "binge":
      return recap.binge?.show.image ?? null;
    case "scenes":
      return recap.last?.title.image ?? null;
    default:
      return null;
  }
}

/** A filmstrip needs a few frames to read as one. */
const MIN_STRIP = 3;
const MAX_STRIP = 8;

/** The posters the opening scene's filmstrip runs, each title once; none when there are too few. */
export function titlesStrip(recap: TitlesRecap): string[] {
  const posters = [...recap.topTitles, ...recap.rewatched, ...recap.finished, ...(recap.anime?.titles.map((anime) => anime.title) ?? [])]
    .map((row) => row.image)
    .filter((image): image is string => Boolean(image));
  const unique = [...new Set(posters)].slice(0, MAX_STRIP);
  return unique.length >= MIN_STRIP ? unique : [];
}
