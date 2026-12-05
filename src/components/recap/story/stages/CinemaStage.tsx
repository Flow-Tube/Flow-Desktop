import { useSoftBackdrop } from "../../../../lib/recap/softBackdrop";
import { FilmStrip } from "./FilmStrip";

/**
 * A screening room: the scene's artwork as soft light behind it, grain, a slow streak of projector
 * light and letterbox bars. Without artwork it stands on the scene's tinted ground.
 */
export function CinemaStage({ art, strip }: { art?: string | null; strip?: string[] }) {
  const soft = useSoftBackdrop(art);
  return (
    <>
      {soft && <img src={soft} alt="" className="story-backdrop" />}
      <div className="story-vignette" />
      <div className="story-streak story-loop" />
      {strip && strip.length > 0 && <FilmStrip posters={strip} />}
      <div className="story-grain" />
      <div className="story-letterbox">
        <i />
        <i />
      </div>
    </>
  );
}
