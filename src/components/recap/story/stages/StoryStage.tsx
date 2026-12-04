import type { StoryStageKind } from "../../../../lib/recap/storyStage";
import { AudioStage } from "./AudioStage";
import { BroadcastStage } from "./BroadcastStage";
import { RecapStage } from "./RecapStage";

/** What the current page stands on, in its colours: decoration only, behind everything else. */
export function StoryStage({ stage }: { stage: StoryStageKind }) {
  return (
    <div className={`story-stage story-stage-${stage}`} aria-hidden="true">
      {stage === "recap" ? <RecapStage /> : stage === "broadcast" ? <BroadcastStage /> : <AudioStage />}
    </div>
  );
}
