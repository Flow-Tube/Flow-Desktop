import { useCallback, useEffect, useState } from "react";

import {
  applyTitleImport,
  cancelTitleImport,
  getTitleImports,
  readTitleImport,
  undoTitleImport,
  type ImportPick,
  type ImportPreview,
  type ImportProgress,
  type ImportRecord,
} from "../api/titleImports";
import { getBackendErrorMessage } from "../api/errors";
import { useTitleListsStore } from "../../store/useTitleListsStore";
import { useTitlesStore } from "../../store/useTitlesStore";

export type TitleImportState =
  | { stage: "idle" }
  | { stage: "reading"; fileName: string; progress: ImportProgress | null }
  | { stage: "review"; preview: ImportPreview }
  | { stage: "saving"; preview: ImportPreview }
  | { stage: "done"; record: ImportRecord }
  | { stage: "error"; message: string };

/** The viewer's answer per unsure row: a title, or `null` to skip it. */
export type ImportPicks = Record<number, ImportPick | null>;

/** Everything an import or an undo changes is read again, so pages show it without a restart. */
async function reloadTitles(): Promise<void> {
  useTitlesStore.setState({ progress: {} });
  const titles = useTitlesStore.getState();
  await Promise.all([titles.loadLibrary(), titles.loadContinue(), useTitleListsStore.getState().load()]);
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** Reading, checking and writing an import from another app, and the list of past imports to undo. */
export function useTitleImport() {
  const [state, setState] = useState<TitleImportState>({ stage: "idle" });
  const [past, setPast] = useState<ImportRecord[] | null>(null);
  const [pastFailed, setPastFailed] = useState(false);

  const loadPast = useCallback(async () => {
    try {
      setPast(await getTitleImports());
      setPastFailed(false);
    } catch (error) {
      console.error("Failed to read past imports", error);
      setPastFailed(true);
    }
  }, []);

  useEffect(() => {
    void loadPast();
  }, [loadPast]);

  const read = useCallback(async (path: string) => {
    setState({ stage: "reading", fileName: baseName(path), progress: null });
    try {
      const preview = await readTitleImport(path, (progress) =>
        setState((current) => (current.stage === "reading" ? { ...current, progress } : current)),
      );
      setState({ stage: "review", preview });
    } catch (error) {
      setState({ stage: "error", message: getBackendErrorMessage(error) });
    }
  }, []);

  const apply = useCallback(
    async (picks: ImportPicks) => {
      if (state.stage !== "review") return;
      const preview = state.preview;
      setState({ stage: "saving", preview });
      try {
        const chosen = Object.values(picks).filter((pick): pick is ImportPick => pick !== null);
        const record = await applyTitleImport(preview.session, chosen);
        setState({ stage: "done", record });
        await Promise.all([reloadTitles(), loadPast()]);
      } catch (error) {
        setState({ stage: "error", message: getBackendErrorMessage(error) });
      }
    },
    [state, loadPast],
  );

  const reset = useCallback(() => {
    if (state.stage === "review") void cancelTitleImport().catch(() => undefined);
    setState({ stage: "idle" });
  }, [state.stage]);

  /** Throws when the undo fails, for the caller's toast. */
  const undo = useCallback(
    async (id: number) => {
      await undoTitleImport(id);
      if (state.stage === "done" && state.record.id === id) setState({ stage: "idle" });
      await Promise.all([reloadTitles(), loadPast()]);
    },
    [state, loadPast],
  );

  return { state, past, pastFailed, read, apply, reset, undo };
}
