import { useState } from "react";
import { Loader2, Undo2 } from "lucide-react";

import type { ImportRecord } from "../../../lib/api/titleImports";
import { confirmAction } from "../../../lib/dialogs";
import { joinIsolated } from "../../../lib/direction";
import { getPlural, getString } from "../../../lib/i18n/index";
import { useUiStore } from "../../../store/useUiStore";
import { Button } from "../../ui/Button";
import { importSourceName } from "./importSources";

function summary(record: ImportRecord): string {
  return joinIsolated([
    getPlural("titles_import_done_titles", record.titles),
    record.episodes > 0 ? getPlural("titles_import_done_episodes", record.episodes) : null,
    record.diary > 0 ? getPlural("titles_import_done_diary", record.diary) : null,
    record.lists > 0 ? getPlural("titles_import_done_lists", record.lists) : null,
  ]);
}

interface PastImportsProps {
  imports: ImportRecord[];
  onUndo: (id: number) => Promise<void>;
}

/** Earlier imports, newest first, each with Undo (Q4). */
export function PastImports({ imports, onUndo }: PastImportsProps) {
  const showToast = useUiStore((s) => s.showToast);
  const [undoing, setUndoing] = useState<number | null>(null);
  if (imports.length === 0) return null;

  const undo = async (record: ImportRecord) => {
    const ok = await confirmAction({
      title: getString("titles_import_undo_title"),
      message: getString("titles_import_undo_body"),
      confirmLabel: getString("titles_import_undo"),
      destructive: true,
    });
    if (!ok) return;
    setUndoing(record.id);
    try {
      await onUndo(record.id);
      showToast({ variant: "success", message: getString("titles_import_undone") });
    } catch (error) {
      console.error("Failed to undo an import", error);
      showToast({ variant: "error", message: getString("titles_import_undo_failed") });
    } finally {
      setUndoing(null);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">{getString("titles_import_past")}</h3>
      <ul className="flex flex-col gap-1">
        {imports.map((record) => (
          <li key={record.id} className="flex items-center gap-3 rounded-xl bg-surface-container px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-chrome-neutral-100">
                {joinIsolated([importSourceName(record.source), new Date(record.createdAt).toLocaleDateString()])}
              </p>
              <p className="truncate text-xs text-chrome-neutral-400">
                {record.undoneAt ? getString("titles_import_was_undone") : summary(record)}
              </p>
            </div>
            {!record.undoneAt && (
              <Button type="button" size="sm" variant="ghost" disabled={undoing !== null} onClick={() => void undo(record)}>
                {undoing === record.id ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />}
                {getString("titles_import_undo")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
