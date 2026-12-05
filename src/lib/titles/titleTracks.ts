import type { TrackOption } from "./titleEngines";
import { primaryLanguage } from "./mediaLanguage";

/**
 * The subtitles to start with: the viewer's language when the audio is in another one; when it
 * isn't, forced subtitles in the audio's language (for signs and foreign lines); else what the
 * source marked default, or none.
 */
export function pickSubtitle(
  audioLang: string | null,
  options: TrackOption[],
  viewerLang: string | null,
  defaultId: string | null,
): string | null {
  const audio = primaryLanguage(audioLang);
  const viewer = primaryLanguage(viewerLang);
  const inLanguage = (lang: string, forced: boolean) =>
    options.find((option) => option.forced === forced && primaryLanguage(option.lang) === lang)?.id;
  if (audio && viewer && audio !== viewer) {
    return inLanguage(viewer, false) ?? inLanguage(viewer, true) ?? defaultId;
  }
  if (audio) return inLanguage(audio, true) ?? defaultId;
  return defaultId;
}
