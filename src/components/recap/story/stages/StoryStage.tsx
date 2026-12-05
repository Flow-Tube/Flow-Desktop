import type { StoryStageKind } from "../../../../lib/recap/storyStage";
import { AnimeStage } from "./AnimeStage";
import { AudioStage } from "./AudioStage";
import { BroadcastStage } from "./BroadcastStage";
import { CinemaStage } from "./CinemaStage";
import { RecapStage } from "./RecapStage";

/** What the current page stands on, in its colours: decoration only, behind everything else. */
export function StoryStage({ stage, art, strip }: { stage: StoryStageKind; art?: string | null; strip?: string[] }) {
  return (
    <div className={`story-stage story-stage-${stage}`} aria-hidden="true">
      {stage === "broadcast" ? (
        <BroadcastStage />
      ) : stage === "audio" ? (
        <AudioStage />
      ) : stage === "cinema" ? (
        <CinemaStage art={art} strip={strip} />
      ) : stage === "anime" ? (
        <AnimeStage />
      ) : (
        <RecapStage />
      )}
    </div>
  );
}
