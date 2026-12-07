import { useEffect, useRef, useState } from "react";

import { normalizeBackendError } from "../api/errors";
import { openLocalTitleFile, type OpenedLocalFile } from "../api/titleLocalMatches";
import { getString } from "../i18n/index";
import { useUiStore } from "../../store/useUiStore";

/** What a failed open tells the viewer before Flow searches online instead; nothing for "no file". */
export function localFileNotice(kind: string): string | null {
  if (kind === "localFileMissing") return getString("titles_local_file_drive_missing");
  if (kind === "localFormatUnsupported") return getString("titles_local_file_unsupported");
  return null;
}

/**
 * The viewer's own file for what is about to play, opened once: `undefined` while deciding (or
 * while `skip` is undecided), then the opened file or `null`. A saved download goes first, so
 * `skip` true means no file is looked for.
 */
export function useLocalFileSource(mediaId: string, skip: boolean | undefined): OpenedLocalFile | null | undefined {
  const [decided, setDecided] = useState<OpenedLocalFile | null | undefined>(undefined);
  const asked = useRef(false);
  useEffect(() => {
    if (skip === undefined || asked.current) return;
    asked.current = true;
    if (skip) {
      setDecided(null);
      return;
    }
    void openLocalTitleFile(mediaId)
      .then(setDecided)
      .catch((caught: unknown) => {
        const notice = localFileNotice(normalizeBackendError(caught).kind);
        if (notice) useUiStore.getState().showToast({ variant: "info", message: notice });
        setDecided(null);
      });
  }, [mediaId, skip]);
  return decided;
}
