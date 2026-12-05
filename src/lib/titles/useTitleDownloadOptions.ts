import { useEffect, useState } from "react";

import { normalizeBackendError, type BackendApiError } from "../api/errors";
import { listExternalSubtitles, type SubtitleChoice } from "../api/mediaExt";
import { titleDownloadOptions, type TitleDownloadOptions } from "../api/titleDownloads";

/** What a found stream offers a download: qualities with sizes, tracks, and room in the folder. */
export function useTitleDownloadOptions(
  pick: { resolveId: string; streamId: number } | null,
  folder: string | null,
): { options: TitleDownloadOptions | null; loading: boolean; error: BackendApiError | null } {
  const [options, setOptions] = useState<TitleDownloadOptions | null>(null);
  const [error, setError] = useState<BackendApiError | null>(null);
  const [loading, setLoading] = useState(false);
  const resolveId = pick?.resolveId ?? null;
  const streamId = pick?.streamId ?? null;

  useEffect(() => {
    if (resolveId === null || streamId === null) {
      setOptions(null);
      return;
    }
    let live = true;
    setLoading(true);
    setError(null);
    titleDownloadOptions(resolveId, streamId, folder)
      .then((next) => {
        if (live) setOptions(next);
      })
      .catch((caught) => {
        if (live) {
          setOptions(null);
          setError(normalizeBackendError(caught));
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [resolveId, streamId, folder]);

  return { options, loading, error };
}

/** One OpenSubtitles file per language, for adding to a download. */
export function useDownloadSubtitleChoices(mediaId: string, enabled: boolean): SubtitleChoice[] {
  const [choices, setChoices] = useState<SubtitleChoice[]>([]);
  useEffect(() => {
    setChoices([]);
    if (!enabled) return;
    let live = true;
    listExternalSubtitles(mediaId)
      .then((all) => {
        if (!live) return;
        const firstPerLanguage = new Map<string, SubtitleChoice>();
        for (const choice of all) if (choice.lang && !firstPerLanguage.has(choice.lang)) firstPerLanguage.set(choice.lang, choice);
        setChoices([...firstPerLanguage.values()]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [mediaId, enabled]);
  return choices;
}
