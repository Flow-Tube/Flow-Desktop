import { useSoftBackdrop } from "../../../../lib/recap/softBackdrop";

/**
 * A screening room: the scene's artwork as soft light behind it, grain, a slow streak of projector
 * light and letterbox bars. Without artwork it stands on the scene's tinted ground.
 */
export function CinemaStage({ art }: { art?: string | null }) {
  const soft = useSoftBackdrop(art);
  return (
    <>
      {soft && <img src={soft} alt="" className="story-backdrop" />}
      <div className="story-vignette" />
      <div className="story-streak story-loop" />
      <div className="story-grain" />
      <div className="story-letterbox">
        <i />
        <i />
      </div>
    </>
  );
}
