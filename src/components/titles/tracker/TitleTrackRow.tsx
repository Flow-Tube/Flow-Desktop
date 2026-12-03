import { useState, type ReactNode } from "react";
import { Repeat, StickyNote } from "lucide-react";

import type { TitleSummary } from "../../../lib/api/titles";
import { getPlural, getString } from "../../../lib/i18n/index";
import { starsOf } from "../../../lib/titles/diary";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { Button } from "../../ui/Button";
import { StarRating } from "../../ui/StarRating";
import { NotesDialog } from "./NotesDialog";
import { useTrackedEntry } from "./useStatusActions";

interface TitleTrackRowProps {
  title: TitleSummary;
  onRewatch: () => void;
  /** Before the rating, such as the status and watched buttons. */
  leading?: ReactNode;
}

/** Under a title's actions: the viewer's status, rating, notes and how often they rewatched it. */
export function TitleTrackRow({ title, onRewatch, leading }: TitleTrackRowProps) {
  const entry = useTrackedEntry(title.id);
  const track = useTitlesStore((s) => s.track);
  const [editingNotes, setEditingNotes] = useState(false);
  const rating = entry?.rating ?? null;
  const notesLabel = getString(entry?.notes ? "titles_notes_edit" : "titles_notes_add");
  return (
    <div className="flex flex-wrap items-center gap-2">
      {leading}
      {/* Stars and notes share one pill, so the row is all pills of one height. */}
      <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-surface-container-high pe-1 ps-3">
        {/* StarRating aligns itself to the top of its row; the wrapper keeps it centred. */}
        <span className="flex">
          <StarRating
            value={rating}
            onChange={(value) => void track(title, { type: "rating", rating: value })}
            label={getString("titles_your_rating")}
            valueText={rating ? getString("titles_stars", starsOf(rating)) : getString("titles_not_rated")}
            onPill
          />
        </span>
        <span aria-hidden="true" className="h-5 w-px bg-chrome-neutral-700" />
        <button
          type="button"
          aria-label={notesLabel}
          title={notesLabel}
          onClick={() => setEditingNotes(true)}
          className="grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-200 transition-colors duration-200 ease-out hover:bg-surface-container-highest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <StickyNote size={18} className={entry?.notes ? "text-primary" : undefined} />
        </button>
      </span>
      {entry && entry.rewatches > 0 ? (
        <Button type="button" variant="tonal" onClick={onRewatch} title={getString("titles_log_rewatch")} className="focus-visible:ring-2 focus-visible:ring-primary">
          <Repeat size={16} />
          {getPlural("titles_rewatched", entry.rewatches)}
        </Button>
      ) : null}
      {editingNotes ? <NotesDialog title={title} notes={entry?.notes ?? null} onClose={() => setEditingNotes(false)} /> : null}
    </div>
  );
}
