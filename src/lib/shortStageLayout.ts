/** The comments or description panel beside a Short, at its widest and narrowest. */
export const SHORT_PANEL_MAX = 560;
export const SHORT_PANEL_MIN = 360;

/** The row's start padding, and its end padding, which leaves room for the feed's up and down buttons. */
const ROW_START = 24;
const ROW_END = 80;
/** The action buttons' column while a panel is open: the buttons' own width. */
const ACTIONS = 56;

export interface ShortStageLayout {
  /** Everything in the row but the video and the panel, for `.short-frame`'s height rule. */
  sides: number;
  panel: number;
  /** The channel and title move onto the video, since a column for them would cost it height. */
  compact: boolean;
}

/**
 * How a stage of `width` by `height` (inside its padding) fits a Short with a panel open. The video
 * keeps its full height first; the panel narrows to its minimum next, then the channel column goes.
 * Only after that does `.short-frame` shrink the video. `wide` is the `lg` breakpoint, where the
 * channel column and the gaps grow.
 */
export function shortStageLayout(width: number, height: number, wide: boolean): ShortStageLayout {
  const gap = wide ? 32 : 24;
  const info = wide ? 280 : 260;
  const video = (height * 9) / 16;
  const bare = ROW_START + ROW_END + ACTIONS + gap;
  const withInfo = bare + info + gap;
  const room = width - withInfo - video;
  if (room >= SHORT_PANEL_MIN) {
    return { sides: withInfo, panel: Math.min(SHORT_PANEL_MAX, Math.floor(room)), compact: false };
  }
  const panel = Math.floor(Math.min(SHORT_PANEL_MAX, Math.max(SHORT_PANEL_MIN, width - bare - video)));
  return { sides: bare, panel, compact: true };
}
