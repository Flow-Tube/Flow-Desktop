import type { StoryPage } from "./storyPages";

/**
 * What a story page stands on. Recap is today's tinted ground with its tiles and chips, for the pages
 * about you; broadcast is a monitor for what you watched; audio is a spotlight for what you played.
 * Cinema and anime are the Movies & TV story's (`titlesStoryPages.ts`).
 */
export type StoryStageKind = "recap" | "broadcast" | "audio" | "cinema" | "anime";

const STAGES: Record<StoryPage["kind"], StoryStageKind> = {
  intro: "recap",
  topChannel: "broadcast",
  onRepeat: "broadcast",
  topics: "broadcast",
  searches: "broadcast",
  topArtist: "audio",
  songs: "audio",
  clock: "recap",
  week: "recap",
  newToYou: "broadcast",
  formats: "recap",
  kept: "broadcast",
  passedOn: "broadcast",
  sponsor: "broadcast",
  standout: "recap",
  summary: "recap",
};

export const storyStage = (kind: StoryPage["kind"]): StoryStageKind => STAGES[kind];
