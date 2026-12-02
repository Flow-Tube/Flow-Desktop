import { Bookmark, BookmarkCheck, Check, CheckCheck, CircleCheck } from "lucide-react";

import type { TitleSummary } from "../../lib/api/titles";
import { getString } from "../../lib/i18n/index";
import { useTitlesStore } from "../../store/useTitlesStore";
import { Button } from "../ui/Button";

export function WatchlistButton({ title }: { title: TitleSummary }) {
  const saved = useTitlesStore((s) => s.library.some((entry) => entry.id === title.id));
  const toggleSaved = useTitlesStore((s) => s.toggleSaved);
  return (
    <Button
      type="button"
      variant="tonal"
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

/** Marks every aired episode of a show watched at once, with an Undo. */
export function SeenShowButton({ tmdb }: { tmdb: number }) {
  const markShow = useTitlesStore((s) => s.markShow);
  return (
    <Button type="button" variant="tonal" onClick={() => void markShow(tmdb, null)} className="focus-visible:ring-2 focus-visible:ring-primary">
      <CheckCheck size={16} />
      {getString("titles_seen_show")}
    </Button>
  );
}
