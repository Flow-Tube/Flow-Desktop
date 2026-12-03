/** Every face the story and its card draw with, as `document.fonts` names them. */
const STORY_FONTS = ['600 1em "Barlow Condensed"', '700 1em "Barlow Condensed"', '400 1em "JetBrains Mono"', '500 1em "JetBrains Mono"', '400 1em "Instrument Serif"', 'italic 400 1em "Instrument Serif"'];

let loading: Promise<void> | null = null;

/**
 * Starts loading the story's fonts, once. A canvas never waits for a web font by itself, so the share
 * card awaits this before drawing; a font that fails to load leaves the fallback face in its place.
 */
export function loadStoryFonts(): Promise<void> {
  if (!document.fonts) return Promise.resolve();
  loading ??= Promise.all(STORY_FONTS.map((font) => document.fonts.load(font).catch(() => []))).then(() => undefined);
  return loading;
}
