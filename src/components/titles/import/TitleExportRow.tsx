import { useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { exportTitles, type TitleExportFormat } from "../../../lib/api/titleImports";
import { pickSaveFile } from "../../../lib/dialogs";
import { getString, type StringKey } from "../../../lib/i18n/index";
import { useUiStore } from "../../../store/useUiStore";
import { Button } from "../../ui/Button";

const FORMATS: { format: TitleExportFormat; label: StringKey; file: string; ext: string }[] = [
  { format: "flow", label: "titles_export_flow", file: "flow-movies-tv.json", ext: "json" },
  { format: "letterboxd", label: "titles_export_letterboxd", file: "flow-letterboxd.csv", ext: "csv" },
  { format: "csv", label: "titles_export_csv", file: "flow-movies-tv.csv", ext: "csv" },
];

/** Saves your Movies & TV data for another app (Q5). */
export function TitleExportRow() {
  const showToast = useUiStore((s) => s.showToast);
  const [running, setRunning] = useState<TitleExportFormat | null>(null);

  const save = async (item: (typeof FORMATS)[number]) => {
    const label = getString(item.label);
    const path = await pickSaveFile(label, item.file, [{ name: label, extensions: [item.ext] }]);
    if (!path) return;
    setRunning(item.format);
    try {
      await exportTitles(item.format, path);
      showToast({ variant: "success", message: getString("titles_export_done") });
    } catch (error) {
      console.error("Failed to export Movies & TV data", error);
      showToast({ variant: "error", message: getString("titles_export_failed") });
    } finally {
      setRunning(null);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-widest text-chrome-neutral-500">{getString("titles_export_title")}</h3>
      <p className="text-xs text-chrome-neutral-400">{getString("titles_export_body")}</p>
      <div className="flex flex-wrap gap-2">
        {FORMATS.map((item) => (
          <Button key={item.format} type="button" variant="tonal" size="sm" disabled={running !== null} onClick={() => void save(item)}>
            {running === item.format ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            {getString(item.label)}
          </Button>
        ))}
      </div>
    </div>
  );
}
