import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { AlertCircle, Check, Clapperboard, Loader2, Upload } from "lucide-react";

import { TITLE_IMPORT_EXTENSIONS, type ImportRecord } from "../../../lib/api/titleImports";
import { pickFile } from "../../../lib/dialogs";
import { getString } from "../../../lib/i18n/index";
import { useTitleImport } from "../../../lib/titles/useTitleImport";
import { Button } from "../../ui/Button";
import { ImportReview } from "./ImportReview";
import { IMPORT_HOW_TO, importSourceName } from "./importSources";
import { PastImports } from "./PastImports";
import { TitleExportRow } from "./TitleExportRow";

function isEmptyImport(record: ImportRecord): boolean {
  return record.titles + record.episodes + record.diary + record.lists === 0;
}

/** The section's id, for links that open the import page at it. */
export const TITLE_IMPORT_ANCHOR = "movies-tv-import";

/** Movies & TV history from Letterboxd, IMDb, Trakt, Simkl or MyAnimeList, read on this computer. */
export function TitleImportSection() {
  const { state, past, read, apply, reset, undo } = useTitleImport();
  const { hash } = useLocation();
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    if (hash === `#${TITLE_IMPORT_ANCHOR}`) section.current?.scrollIntoView({ block: "start" });
  }, [hash]);

  const choose = async () => {
    const path = await pickFile(getString("titles_import_choose"), [{ name: getString("titles_import_files"), extensions: TITLE_IMPORT_EXTENSIONS }]);
    if (path) void read(path);
  };

  return (
    <section ref={section} id={TITLE_IMPORT_ANCHOR} className="surface-panel flex flex-col gap-5 rounded-2xl p-5">
      <header className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-container-high text-chrome-neutral-300">
          <Clapperboard size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-chrome-neutral-100">{getString("titles_import_title")}</h2>
          <p className="mt-0.5 text-xs text-chrome-neutral-400">{getString("titles_import_subtitle")}</p>
        </div>
      </header>

      {(state.stage === "idle" || state.stage === "error") && (
        <div className="flex flex-col gap-4">
          {state.stage === "error" && (
            <p className="flex items-start gap-2 rounded-xl bg-chrome-red-950/30 px-3 py-2 text-xs text-chrome-red-400">
              <AlertCircle size={14} className="mt-px shrink-0" />
              {state.message}
            </p>
          )}
          <ul className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2">
            {IMPORT_HOW_TO.map((item) => (
              <li key={item.source} className="text-xs text-chrome-neutral-400">
                <span className="font-medium text-chrome-neutral-200">{importSourceName(item.source)}</span>
                <span className="mx-1.5 text-chrome-neutral-600">·</span>
                {getString(item.how)}
              </li>
            ))}
          </ul>
          <div>
            <Button type="button" onClick={() => void choose()}>
              <Upload size={14} />
              {getString("titles_import_choose")}
            </Button>
          </div>
        </div>
      )}

      {state.stage === "reading" && (
        <div className="flex flex-col gap-3" aria-live="polite">
          <div className="flex items-center justify-between gap-3 text-xs text-chrome-neutral-400">
            <span className="flex min-w-0 items-center gap-2">
              <Loader2 size={12} className="shrink-0 animate-spin" />
              <span dir="auto" className="truncate">
                {state.progress ? getString("titles_import_matching", state.progress.done, state.progress.total) : getString("titles_import_reading", state.fileName)}
              </span>
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-surface-container-high">
            <div
              className="h-full bg-primary transition-[width] duration-300 ease-out"
              style={{ width: `${state.progress && state.progress.total > 0 ? Math.round((state.progress.done / state.progress.total) * 100) : 0}%` }}
            />
          </div>
        </div>
      )}

      {(state.stage === "review" || state.stage === "saving") && (
        <ImportReview preview={state.preview} saving={state.stage === "saving"} onApply={(picks) => void apply(picks)} onCancel={reset} />
      )}

      {state.stage === "done" && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm text-chrome-neutral-100">
            <Check size={16} className="text-chrome-emerald-500" />
            {getString(isEmptyImport(state.record) ? "titles_import_nothing_new" : "titles_import_complete")}
          </p>
          <Button type="button" variant="tonal" size="sm" onClick={reset}>
            {getString("titles_import_another")}
          </Button>
        </div>
      )}

      {past && <PastImports imports={past} onUndo={undo} />}

      <TitleExportRow />
    </section>
  );
}
