import { useMemo } from "react";

import type { AudioPreference } from "../api/mediaExt";
import { SETTINGS } from "../settings/schema";
import { useBoolPref, usePreference } from "../usePreference";
import { titleDecoders, type TitleDecoders } from "./mediaLanguage";

export interface SearchOptions extends TitleDecoders {
  maxHeight: number;
  audio: AudioPreference;
  /** Results larger than this many gigabytes are left out; 0 keeps them all. */
  maxSizeGb: number;
  /** Skip sources whose every language is one this search doesn't want. */
  myLanguagesOnly: boolean;
}

/** What a search for streams asks for, from the viewer's Movies & TV settings. */
export function useSearchOptions(): SearchOptions {
  const [maxHeight] = usePreference(SETTINGS.TITLES_MAX_HEIGHT, "1080");
  const [audio] = usePreference(SETTINGS.TITLES_AUDIO, "original");
  const [maxSize] = usePreference(SETTINGS.TITLES_MAX_SIZE_GB, "0");
  const [myLanguagesOnly] = useBoolPref(SETTINGS.TITLES_SOURCES_MY_LANGUAGES, true);
  return useMemo(
    () => ({
      maxHeight: Number(maxHeight) || 1080,
      audio: audio === "dubbed" ? "dubbed" : "original",
      maxSizeGb: Number(maxSize) || 0,
      myLanguagesOnly,
      ...titleDecoders(),
    }),
    [maxHeight, audio, maxSize, myLanguagesOnly],
  );
}
