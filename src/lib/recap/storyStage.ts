import type { StoryPage } from "./storyPages";

/**
 * What a story page stands on. Recap is today's tinted ground with its tiles and chips, for the pages
 * about you; broadcast is a monitor for what you watched; audio is a spotlight for what you played.
 */
export type StoryStageKind = "recap" | "broadcast" | "audio";

const STAGES: Record<StoryPage["kind"], StoryStageKind> = {
  intro: "recap",
  topChannel: "broadcast",
  onRepeat: "broadcast",
  topics: "broadcast",
  clock: "recap",
  streak: "recap",
  topArtist: "audio",
  songs: "audio",
  newToYou: "broadcast",
  passedOn: "broadcast",
  formats: "recap",
  sponsor: "broadcast",
  summary: "recap",
};

export const storyStage = (kind: StoryPage["kind"]): StoryStageKind => STAGES[kind];
