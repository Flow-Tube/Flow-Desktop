import { Bookmark, BookmarkCheck, Check, CircleCheck, Play } from "lucide-react";

import type { TitleSummary } from "../../lib/api/titles";
import { getString } from "../../lib/i18n/index";
import { useTitlesStore } from "../../store/useTitlesStore";
import { useTitleWatchStore } from "../../store/useTitleWatchStore";
import { Button } from "../ui/Button";

/** Looks for a movie's streams in the enabled sources and plays the best one. */
export function PlayMovieButton({ movie }: { movie: TitleSummary }) {
  const watch = useTitleWatchStore((s) => s.watch);
  return (
    <Button
      type="button"
      onClick={() => watch({ mediaId: movie.id, kind: "movie", tmdb: movie.tmdb, title: movie.title, detail: movie.year ? String(movie.year) : null, episode: null })}
      className="focus-visible:ring-2 focus-visible:ring-primary"
    >
      <Play size={16} />
      {getString("titles_play")}
    </Button>
  );
}

export function WatchlistButton({ title }: { title: TitleSummary }) {
  const saved = useTitlesStore((s) => s.library.some((entry) => entry.id === title.id));
  const toggleSaved = useTitlesStore((s) => s.toggleSaved);
  return (
    <Button
      type="button"
      variant={saved ? "tonal" : "primary"}
      aria-pressed={saved}
      onClick={() => void toggleSaved(title)}
      className="focus-visible:ring-2 focus-visible:ring-primary"
    >
      {saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
      {getString(saved ? "titles_in_watchlist" : "titles_add_watchlist")}
    </Button>
  );
}

interface WatchedButtonProps {
  watched: boolean;
  onToggle: () => void;
  label?: { on: string; off: string };
}

export function WatchedButton({ watched, onToggle, label }: WatchedButtonProps) {
  return (
    <Button
      type="button"
      variant="tonal"
      aria-pressed={watched}
      onClick={onToggle}
      className="focus-visible:ring-2 focus-visible:ring-primary"
    >
      {watched ? <CircleCheck size={16} className="text-primary" /> : <Check size={16} />}
      {watched ? (label?.on ?? getString("titles_watched")) : (label?.off ?? getString("titles_mark_watched"))}
    </Button>
  );
}
