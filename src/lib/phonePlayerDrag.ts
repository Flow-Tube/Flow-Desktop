/** A drag down past this share of the screen closes the phone player; a shorter one springs back. */
const CLOSE_SHARE = 0.22;
/** A downward flick this fast, in px a second, closes it whatever the distance. */
const CLOSE_FLING_PX_PER_S = 500;

/** Where the open phone player settles after a drag down, as sheets do on the iPhone. */
export function phoneDragTarget(progress: number, downwardVelocity: number): 0 | 1 {
  if (downwardVelocity > CLOSE_FLING_PX_PER_S) return 0;
  // Pushed back up before the release: the drag was called off.
  if (downwardVelocity < -CLOSE_FLING_PX_PER_S) return 1;
  return progress < 1 - CLOSE_SHARE ? 0 : 1;
}
