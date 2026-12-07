import { useState } from "react";

import type { TitleSummary } from "../../lib/api/titles";
import type { LocalMatch, MatchChoice } from "../../lib/api/titleLocalMatches";
import { getString } from "../../lib/i18n/index";
import { episodeId, parseEpisodeId } from "../../lib/titleId";
import { useTitleResults } from "../../lib/titles/useTitleResults";
import { TitlePickRow } from "../titles/search/TitlePickRow";
import { FIELD } from "../titles/tracker/fields";
import { Button } from "../ui/Button";
import { InfoDialog } from "../ui/InfoDialog";
import { SearchInput } from "../ui/SearchInput";

interface LocalMatchSearchDialogProps {
  match: LocalMatch;
  onChoose: (choice: MatchChoice) => void;
  onClose: () => void;
}

/**
 * Picks the title a file is: a movie at once, or a show and then its season and episode, which
 * start from the file's current guess.
 */
export function LocalMatchSearchDialog({ match, onChoose, onClose }: LocalMatchSearchDialogProps) {
  const [query, setQuery] = useState(match.title || match.nameTitle || "");
  const [show, setShow] = useState<TitleSummary | null>(null);
  const guess = match.mediaId ? parseEpisodeId(match.mediaId) : null;
  const [season, setSeason] = useState(String(guess?.season ?? match.nameSeason ?? 1));
  const [episode, setEpisode] = useState(String(guess?.episode ?? match.nameEpisode ?? 1));
  const results = useTitleResults(query);

  const choose = (title: TitleSummary, mediaId: string) =>
    onChoose({ mediaId, title: title.title, year: title.year, poster: title.poster });
  const seasonNumber = Number.parseInt(season, 10);
  const episodeNumber = Number.parseInt(episode, 10);
  const numbersOk = Number.isInteger(seasonNumber) && seasonNumber >= 0 && Number.isInteger(episodeNumber) && episodeNumber >= 1;

  return (
    <InfoDialog
      title={getString("local_matches_search_title")}
      closeLabel={getString("close")}
      onClose={onClose}
      footer={
        show ? (
          <Button type="button" disabled={!numbersOk} onClick={() => choose(show, episodeId(show.tmdb, seasonNumber, episodeNumber))}>
            {getString("local_matches_use")}
          </Button>
        ) : undefined
      }
    >
      <p dir="auto" className="mb-3 break-all text-xs text-chrome-neutral-500">
        {match.fileName}
      </p>
      {show ? (
        <div className="flex flex-col gap-4">
          <TitlePickRow title={show} onPick={() => setShow(null)} />
          <div className="flex gap-3">
            <label className="flex flex-1 flex-col gap-1 text-xs text-chrome-neutral-400">
              {getString("local_matches_season")}
              <input type="number" min={0} inputMode="numeric" value={season} onChange={(e) => setSeason(e.target.value)} className={FIELD} />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-xs text-chrome-neutral-400">
              {getString("local_matches_episode")}
              <input type="number" min={1} inputMode="numeric" value={episode} onChange={(e) => setEpisode(e.target.value)} className={FIELD} />
            </label>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <SearchInput
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={getString("local_matches_search_hint")}
          />
          <div className="flex max-h-[50vh] flex-col overflow-y-auto">
            {results === null ? (
              <p className="px-2 py-6 text-center text-sm text-chrome-neutral-400">{getString("loading")}</p>
            ) : results.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-chrome-neutral-400">
                {getString(query.trim() ? "local_matches_no_results" : "local_matches_search_empty")}
              </p>
            ) : (
              results.map((title) => (
                <TitlePickRow key={title.id} title={title} onPick={() => (title.kind === "movie" ? choose(title, title.id) : setShow(title))} />
              ))
            )}
          </div>
        </div>
      )}
    </InfoDialog>
  );
}
