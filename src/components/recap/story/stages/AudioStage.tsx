const WIDTH = 1280;
const HEIGHT = 240;
const STEP = 16;
const AMPLITUDE = 90;
/** Cycles across the width and phase of each line. */
const WAVES: ReadonlyArray<readonly [number, number]> = [[2, 0], [3, 1], [1.5, 2], [4, 0.5]];

function wavePath([cycles, phase]: readonly [number, number]): string {
  let path = `M0 ${HEIGHT / 2}`;
  for (let x = 0; x <= WIDTH; x += STEP) {
    path += `L${x} ${(HEIGHT / 2 + Math.sin((x / WIDTH) * Math.PI * 2 * cycles + phase) * AMPLITUDE).toFixed(1)}`;
  }
  return path;
}

const PATHS = WAVES.map(wavePath);

/** A spotlight from the cover's colour over thin sine lines that breathe low on the page. */
export function AudioStage() {
  return (
    <>
      <div className="story-spot" />
      <svg className="story-waves story-loop" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none">
        {PATHS.map((path) => (
          <path key={path} d={path} />
        ))}
      </svg>
      <div className="story-grain" />
    </>
  );
}
