import { Artwork } from "../StoryArtwork";

/** Frames in half the strip: at 12vh tall, this covers even a 21:9 window. */
const HALF_FRAMES = 32;

/**
 * The period's posters on a strip of film running slowly along the bottom of the opening scene. Half
 * the strip is wider than any window, and it is listed twice, so it loops without a seam or a gap; it
 * stands still on Linux and with reduced motion, as the other loops do.
 */
export function FilmStrip({ posters }: { posters: string[] }) {
  const half = Array.from({ length: Math.ceil(HALF_FRAMES / posters.length) }, () => posters).flat();
  return (
    <div className="story-filmstrip">
      <div className="story-filmstrip-run story-loop">
        {[...half, ...half].map((url, index) => (
          <Artwork key={index} url={url} className="aspect-[2/3] h-full rounded-sm" />
        ))}
      </div>
    </div>
  );
}
