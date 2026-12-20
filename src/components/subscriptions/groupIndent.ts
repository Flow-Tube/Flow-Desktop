/** One level of a group tree, in pixels, as `INDENTS` steps. */
export const GROUP_INDENT_PX = 20;

const INDENTS = ["ps-3", "ps-8", "ps-13", "ps-18", "ps-23"] as const;

/** The start padding of a group's row. Deeper levels line up with the last step. */
export function groupIndent(depth: number): string {
  return INDENTS[Math.min(depth, INDENTS.length - 1)] ?? INDENTS[0];
}
