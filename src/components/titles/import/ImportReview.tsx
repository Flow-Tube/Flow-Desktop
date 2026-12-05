import { useState } from "react";
import { Info, Loader2 } from "lucide-react";

import type { ImportPreview } from "../../../lib/api/titleImports";
import { getPlural, getString } from "../../../lib/i18n/index";
import type { ImportPicks } from "../../../lib/titles/useTitleImport";
import { Button } from "../../ui/Button";
import { CheckTheseList } from "./CheckTheseList";
import { importSourceName } from "./importSources";

interface ImportReviewProps {
  preview: ImportPreview;
  saving: boolean;
  onApply: (picks: ImportPicks) => void;
  onCancel: () => void;
}

/** What a read file holds, the rows to check, and the button that writes it. */
export function ImportReview({ preview, saving, onApply, onCancel }: ImportReviewProps) {
  const [picks, setPicks] = useState<ImportPicks>({});
  const stats = [
    { count: preview.movies, key: "titles_import_stat_movies" },
    { count: preview.shows, key: "titles_import_stat_shows" },
    { count: preview.watches, key: "titles_import_stat_watches" },
    { count: preview.episodes, key: "titles_import_stat_episodes" },
    { count: preview.ratings, key: "titles_import_stat_ratings" },
    { count: preview.watchlist, key: "titles_import_stat_watchlist" },
    { count: preview.lists, key: "titles_import_stat_lists" },
  ].filter((stat) => stat.count > 0);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-sm font-medium text-chrome-neutral-100">
          {getString("titles_import_found", importSourceName(preview.source), preview.sure, preview.rows)}
        </p>
        <p dir="auto" className="mt-0.5 truncate text-xs text-chrome-neutral-500">{preview.fileName}</p>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
        {stats.map((stat) => (
          <li key={stat.key} className="rounded-xl bg-surface-container px-3 py-2">
            <span className="block text-lg font-semibold tabular-nums text-chrome-neutral-100">{stat.count.toLocaleString()}</span>
            <span className="text-xs text-chrome-neutral-400">{getPlural(stat.key, stat.count)}</span>
          </li>
        ))}
      </ul>
      {preview.notes.map((note) => (
        <p key={note} className="flex items-start gap-2 text-xs text-chrome-neutral-400">
          <Info size={14} className="mt-px shrink-0" />
          {note}
        </p>
      ))}
      <p className="text-xs text-chrome-neutral-400">{getString("titles_import_keeps_yours")}</p>
      {preview.unsure.length > 0 && <CheckTheseList rows={preview.unsure} picks={picks} onChange={setPicks} />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
          {getString("cancel")}
        </Button>
        <Button type="button" onClick={() => onApply(picks)} disabled={saving}>
          {saving && <Loader2 size={14} className="animate-spin" />}
          {getString(saving ? "import_running" : "titles_import_apply")}
        </Button>
      </div>
    </div>
  );
}
