import { useCallback, useEffect, useRef, useState } from "react";

import { listExternalSubtitles, openExternalSubtitle, type OpenedSubtitle, type SubtitleChoice } from "../api/mediaExt";

const PER_LANGUAGE = 3;

const primary = (lang: string | null | undefined) => (lang ?? "").split("-")[0]!.toLowerCase();

/** Up to three files per language, the viewer's language first, then by name. */
export function choicesByLanguage(choices: SubtitleChoice[], viewer: string | null): Array<{ lang: string; files: SubtitleChoice[] }> {
  const groups = new Map<string, SubtitleChoice[]>();
  for (const choice of choices) {
    if (!choice.lang) continue;
    const files = groups.get(choice.lang) ?? [];
    if (files.length < PER_LANGUAGE) groups.set(choice.lang, [...files, choice]);
  }
  const mine = primary(viewer);
  return [...groups.entries()]
    .map(([lang, files]) => ({ lang, files }))
    .sort((a, b) => Number(b.lang === mine) - Number(a.lang === mine) || a.lang.localeCompare(b.lang));
}

/** The file to show on its own: none when a subtitle is on, the audio is the viewer's, or the stream has one. */
export function autoChoice(
  choices: SubtitleChoice[],
  viewer: string | null,
  audio: string | null,
  streamLangs: Array<string | null>,
  subtitleOn: boolean,
): SubtitleChoice | null {
  const mine = primary(viewer);
  if (subtitleOn || !mine || !audio || primary(audio) === mine) return null;
  if (streamLangs.some((lang) => primary(lang) === mine)) return null;
  return choices.find((choice) => choice.lang === mine) ?? null;
}

/**
 * OpenSubtitles files for the playing title: listed once, opened when picked. `opened` holds the
 * files fetched so far, which the player adds as tracks after the stream's own.
 */
export function useExternalSubtitles(mediaId: string, enabled: boolean) {
  const [choices, setChoices] = useState<SubtitleChoice[]>([]);
  const [opened, setOpened] = useState<Array<OpenedSubtitle & { choice: string }>>([]);
  const openedRef = useRef(opened);
  openedRef.current = opened;

  useEffect(() => {
    setChoices([]);
    setOpened([]);
    if (!enabled) return;
    let current = true;
    listExternalSubtitles(mediaId).then(
      (list) => current && setChoices(list),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [mediaId, enabled]);

  /** Fetches a file once; resolves to its place among the opened files, or -1 when it can't be read. */
  const open = useCallback(
    async (choice: SubtitleChoice): Promise<number> => {
      const known = openedRef.current.findIndex((file) => file.choice === choice.id);
      if (known >= 0) return known;
      try {
        const file = await openExternalSubtitle(choice.id);
        const index = openedRef.current.length;
        setOpened((previous) => [...previous, { ...file, lang: choice.lang, choice: choice.id }]);
        return index;
      } catch {
        return -1;
      }
    },
    [],
  );

  return { choices, opened, open };
}
