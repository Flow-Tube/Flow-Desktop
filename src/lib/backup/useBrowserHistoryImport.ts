import { useCallback, useEffect, useRef, useState } from "react";

import type { ImportFailure, ImportReport } from "../api/backup";
import {
  getBrowserProfiles,
  importBrowserHistory,
  readBrowserHistory,
  stopBrowserHistoryLookup,
  type BrowserHistoryPreview,
  type BrowserProfiles,
} from "../api/browserHistory";
import type { ImportProgress } from "../api/titleImports";
import { getString } from "../i18n/index";
import { importFailureMessage } from "./otherAppImport";
import { refreshAfterRestore } from "./refreshAfterRestore";

export type BrowserImportState =
  | { stage: "choose"; error?: string }
  | { stage: "reading" }
  | { stage: "preview"; preview: BrowserHistoryPreview }
  | { stage: "importing"; progress: ImportProgress | null; stopping: boolean };

function failureMessage(reason: ImportFailure): string {
  if (reason === "no_videos") return getString("browser_history_no_videos");
  if (reason === "no_content") return getString("browser_history_no_history");
  return importFailureMessage(reason);
}

/** Finding the browsers on this computer, checking one's history and importing it once confirmed. */
export function useBrowserHistoryImport(onDone: (report: ImportReport) => void) {
  const [found, setFound] = useState<BrowserProfiles | null>(null);
  const [state, setState] = useState<BrowserImportState>({ stage: "choose" });
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    let closed = false;
    getBrowserProfiles()
      .catch((error) => {
        console.error("Failed to look for browsers", error);
        return { profiles: [], sandboxed: false };
      })
      .then((profiles) => {
        if (!closed) setFound(profiles);
      });
    return () => {
      closed = true;
    };
  }, []);

  const read = useCallback(async (path: string) => {
    setState({ stage: "reading" });
    try {
      const result = await readBrowserHistory(path);
      setState(
        result.type === "read"
          ? { stage: "preview", preview: result.preview }
          : { stage: "choose", error: failureMessage(result.reason) },
      );
    } catch (error) {
      console.error("Failed to read a browser history", error);
      setState({ stage: "choose", error: failureMessage("failed") });
    }
  }, []);

  const apply = useCallback(async (session: number) => {
    setState({ stage: "importing", progress: null, stopping: false });
    try {
      const outcome = await importBrowserHistory(session, (progress) =>
        setState((current) => (current.stage === "importing" ? { ...current, progress } : current)),
      );
      if (outcome.type === "failed") {
        setState({ stage: "choose", error: failureMessage(outcome.reason) });
        return;
      }
      await refreshAfterRestore();
      setState({ stage: "choose" });
      onDoneRef.current(outcome.report);
    } catch (error) {
      console.error("Failed to import a browser history", error);
      setState({ stage: "choose", error: failureMessage("failed") });
    }
  }, []);

  /** Saves now; the videos not looked up yet keep their tab titles. */
  const skipLookups = useCallback(() => {
    setState((current) => (current.stage === "importing" ? { ...current, stopping: true } : current));
    stopBrowserHistoryLookup().catch((error) => console.error("Failed to stop looking titles up", error));
  }, []);

  const cancel = useCallback(() => setState({ stage: "choose" }), []);

  return { found, state, read, apply, skipLookups, cancel };
}
