import { useState } from "react";
import { Search } from "lucide-react";

import type { ImportPick, UnsureRow } from "../../../lib/api/titleImports";
import type { TitleSummary } from "../../../lib/api/titles";
import { joinIsolated } from "../../../lib/direction";
import { getPlural, getString } from "../../../lib/i18n/index";
import type { ImportPicks } from "../../../lib/titles/useTitleImport";
import { Button } from "../../ui/Button";
import { TitlePickRow } from "../search/TitlePickRow";
import { TitleFindDialog } from "./TitleFindDialog";

/** "Heat (1995)" as the file wrote it. */
function rowName(row: UnsureRow): string {
  return row.year ? `${row.title} (${row.year})` : row.title;
}

function pickOf(row: UnsureRow, title: TitleSummary): ImportPick {
  return { row: row.row, kind: title.kind, tmdb: title.tmdb };
}

interface CheckRowProps {
  row: UnsureRow;
  pick: ImportPick | null | undefined;
  found: TitleSummary | undefined;
  onPick: (pick: ImportPick | null, found?: TitleSummary) => void;
  onFind: () => void;
}

function CheckRow({ row, pick, found, onPick, onFind }: CheckRowProps) {
  const isPicked = (title: TitleSummary) => pick?.tmdb === title.tmdb && pick.kind === title.kind;
  const offered = found && !row.candidates.some((c) => c.id === found.id) ? [found, ...row.candidates] : row.candidates;
  return (
    <li className="flex flex-col gap-2 rounded-xl bg-surface-container px-3 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-chrome-neutral-300">
          <span dir="auto" className="font-medium text-chrome-neutral-100">{rowName(row)}</span>
          <span className="ms-2 text-xs text-chrome-neutral-500">
            {getString(row.candidates.length === 0 && !found ? "titles_import_not_found" : "titles_import_which_one")}
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-1">
          <Button type="button" size="sm" variant="ghost" onClick={onFind}>
            <Search size={14} />
            {getString("local_matches_find")}
          </Button>
          <Button type="button" size="sm" variant={pick === null || pick === undefined ? "tonal" : "ghost"} aria-pressed={!pick} onClick={() => onPick(null)}>
            {getString("titles_import_skip")}
          </Button>
        </div>
      </div>
      {offered.length > 0 && (
        <div className="grid grid-cols-1 gap-1 md:grid-cols-3">
          {offered.map((title) => (
            <TitlePickRow key={title.id} title={title} picked={isPicked(title)} onPick={() => onPick(isPicked(title) ? null : pickOf(row, title), title)} />
          ))}
        </div>
      )}
    </li>
  );
}

interface CheckTheseListProps {
  rows: UnsureRow[];
  picks: ImportPicks;
  onChange: (picks: ImportPicks) => void;
}

/** Rows the matcher wasn't sure about (Q3): pick one of its guesses, find the title, or skip it. Skipped is the default. */
export function CheckTheseList({ rows, picks, onChange }: CheckTheseListProps) {
  const [finding, setFinding] = useState<UnsureRow | null>(null);
  const [found, setFound] = useState<Record<number, TitleSummary>>({});
  const chosen = Object.values(picks).filter(Boolean).length;
  const set = (row: UnsureRow, pick: ImportPick | null, title?: TitleSummary) => {
    onChange({ ...picks, [row.row]: pick });
    if (pick && title) setFound((current) => ({ ...current, [row.row]: title }));
  };
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold text-chrome-neutral-100">{getString("titles_import_check_title")}</h3>
        <p className="mt-0.5 text-xs text-chrome-neutral-400">
          {joinIsolated([getPlural("titles_import_check_count", rows.length), getPlural("titles_import_picked_count", chosen)])}
        </p>
      </div>
      <ul className="flex max-h-[min(36rem,60vh)] flex-col gap-2 overflow-y-auto pe-1">
        {rows.map((row) => (
          <CheckRow
            key={row.row}
            row={row}
            pick={picks[row.row]}
            found={found[row.row]}
            onPick={(pick, title) => set(row, pick, title)}
            onFind={() => setFinding(row)}
          />
        ))}
      </ul>
      {finding && (
        <TitleFindDialog
          initial={finding.title}
          context={rowName(finding)}
          onClose={() => setFinding(null)}
          onPick={(title) => {
            set(finding, pickOf(finding, title), title);
            setFinding(null);
          }}
        />
      )}
    </section>
  );
}
