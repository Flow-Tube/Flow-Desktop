/**
 * A manga page: the ground cut into slanted panels in the scene's colour, halftone dots fading in
 * from two corners, and grain. All of it stands still: an animated clip-path repaints every frame.
 */
export function AnimeStage() {
  return (
    <>
      <div className="story-panel story-panel-start" />
      <div className="story-panel story-panel-end" />
      <div className="story-halftone story-halftone-start" />
      <div className="story-halftone story-halftone-end" />
      <div className="story-grain" />
    </>
  );
}
