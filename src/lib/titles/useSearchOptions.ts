import { useMemo } from "react";

import type { AudioPreference } from "../api/mediaExt";
import { SETTINGS } from "../settings/schema";
import { usePreference } from "../usePreference";
import { titleDecoders, type TitleDecoders } from "./mediaLanguage";

export interface SearchOptions extends TitleDecoders {
  maxHeight: number;
  audio: AudioPreference;
  /** Results larger than this many gigabytes are left out; 0 keeps them all. */
  maxSizeGb: number;
}

/** What a search for streams asks for, from the viewer's Movies & TV settings. */
export function useSearchOptions(): SearchOptions {
  const [maxHeight] = usePreference(SETTINGS.TITLES_MAX_HEIGHT, "1080");
  const [audio] = usePreference(SETTINGS.TITLES_AUDIO, "original");
  const [maxSize] = usePreference(SETTINGS.TITLES_MAX_SIZE_GB, "0");
  return useMemo(
    () => ({
      maxHeight: Number(maxHeight) || 1080,
      audio: audio === "dubbed" ? "dubbed" : "original",
      maxSizeGb: Number(maxSize) || 0,
      ...titleDecoders(),
    }),
    [maxHeight, audio, maxSize],
  );
}
