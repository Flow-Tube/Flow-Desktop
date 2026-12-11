/** What the player knew when one of its media elements started playing. */
export interface MediaStart {
  /** The player itself asked for playback (its desired-playing flag). */
  wanted: boolean;
  /** The player store says a video is playing. */
  storePlaying: boolean;
  /** A source or quality switch owns the elements and restarts them itself. */
  switchingSource: boolean;
}

/**
 * True when the video or its separate audio started although nothing in Flow asked for it.
 * WebKit resumes media on its own after an interruption, such as when a Mac wakes from sleep,
 * even media that was paused before it (#890, #944). Such a start is paused again.
 */
export function isUnaskedStart({ wanted, storePlaying, switchingSource }: MediaStart): boolean {
  return !wanted && !storePlaying && !switchingSource;
}
