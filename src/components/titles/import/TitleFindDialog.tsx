import { useState } from "react";

import type { TitleSummary } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { useTitleResults } from "../../../lib/titles/useTitleResults";
import { InfoDialog } from "../../ui/InfoDialog";
import { SearchInput } from "../../ui/SearchInput";
import { TitlePickRow } from "../search/TitlePickRow";

interface TitleFindDialogProps {
  /** What to search for first: the name the file gave. */
  initial: string;
  /** The line under the dialog's title, such as the row as the file wrote it. */
  context: string;
  onPick: (title: TitleSummary) => void;
  onClose: () => void;
}

/** Searches TMDB for a movie or show and picks one. */
export function TitleFindDialog({ initial, context, onPick, onClose }: TitleFindDialogProps) {
  const [query, setQuery] = useState(initial);
  const results = useTitleResults(query);
  return (
    <InfoDialog title={getString("titles_import_find_title")} closeLabel={getString("close")} onClose={onClose}>
      <p dir="auto" className="mb-3 text-xs text-chrome-neutral-500">
        {context}
      </p>
      <div className="flex flex-col gap-3">
        <SearchInput autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={getString("local_matches_search_hint")} />
        <div className="flex max-h-[50vh] flex-col overflow-y-auto">
          {results === null ? (
            <p className="px-2 py-6 text-center text-sm text-chrome-neutral-400">{getString("loading")}</p>
          ) : results.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-chrome-neutral-400">
              {getString(query.trim() ? "local_matches_no_results" : "local_matches_search_empty")}
            </p>
          ) : (
            results.map((title) => <TitlePickRow key={title.id} title={title} onPick={() => onPick(title)} />)
          )}
        </div>
      </div>
    </InfoDialog>
  );
}
