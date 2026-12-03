import type { GatePhase } from "../../../lib/recap/useStoryTurn";

/** Two panels in the stage's dark that shut over the page and open on the next, below the story's frame. */
export function StoryGate({ phase }: { phase: GatePhase }) {
  return (
    <div className="story-gate" data-phase={phase} aria-hidden="true">
      <i />
      <i />
    </div>
  );
}
