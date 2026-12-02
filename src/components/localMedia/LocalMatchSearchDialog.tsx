import { useEffect, useState } from "react";
import { Film } from "lucide-react";

import type { TitleSummary } from "../../lib/api/titles";
import { suggestTitles } from "../../lib/api/titles";
import type { LocalMatch, MatchChoice } from "../../lib/api/titleLocalMatches";
import { joinIsolated } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { episodeId, parseEpisodeId } from "../../lib/titleId";
import { useDebounce } from "../../lib/useDebounce";
import { FIELD } from "../titles/tracker/fields";
import { Button } from "../ui/Button";
import { InfoDialog } from "../ui/InfoDialog";
import { SearchInput } from "../ui/SearchInput";

interface LocalMatchSearchDialogProps {
  match: LocalMatch;
  onChoose: (choice: MatchChoice) => void;
  onClose: () => void;
}

/** Titles named like the query, empty until something is typed; `null` while it loads. */
function useTitleResults(query: string): TitleSummary[] | null {
  const typed = useDebounce(query.trim(), 300);
  const [results, setResults] = useState<TitleSummary[] | null>([]);
  useEffect(() => {
    if (!typed) {
      setResults([]);
      return;
    }
    let live = true;
    setResults(null);
    suggestTitles(typed)
      .then((found) => live && setResults(found.titles))
      .catch((error) => {
        console.error("Failed to search titles", error);
        if (live) setResults([]);
      });
    return () => {
      live = false;
    };
  }, [typed]);
  return results;
}

function Poster({ src }: { src: string | null }) {
  return src ? (
    <img src={src} alt="" loading="lazy" decoding="async" className="h-[54px] w-9 shrink-0 rounded-md object-cover" />
  ) : (
    <span className="grid h-[54px] w-9 shrink-0 place-items-center rounded-md bg-surface-container-high text-chrome-neutral-500">
      <Film size={16} />
    </span>
  );
}

const ROW =
  "flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start transition-colors duration-200 ease-out hover:bg-surface-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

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
          <button type="button" className={ROW} onClick={() => setShow(null)}>
            <Poster src={show.poster} />
            <span className="min-w-0">
              <span dir="auto" className="block truncate font-medium text-chrome-neutral-100">{show.title}</span>
              <span className="text-xs text-chrome-neutral-400">{joinIsolated([show.year ? String(show.year) : null, getString("titles_kind_tv")])}</span>
            </span>
          </button>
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
                <button
                  key={title.id}
                  type="button"
                  className={ROW}
                  onClick={() => (title.kind === "movie" ? choose(title, title.id) : setShow(title))}
                >
                  <Poster src={title.poster} />
                  <span className="min-w-0">
                    <span dir="auto" className="block truncate font-medium text-chrome-neutral-100">{title.title}</span>
                    <span className="text-xs text-chrome-neutral-400">
                      {joinIsolated([title.year ? String(title.year) : null, getString(title.kind === "movie" ? "titles_kind_movie" : "titles_kind_tv")])}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </InfoDialog>
  );
}
