import { useState, type ReactNode } from "react";
import { Repeat, StickyNote } from "lucide-react";

import type { TitleSummary } from "../../../lib/api/titles";
import { getPlural, getString } from "../../../lib/i18n/index";
import { starsOf } from "../../../lib/titles/diary";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { Button } from "../../ui/Button";
import { StarRating } from "../../ui/StarRating";
import { ICON_ACTION } from "../TitleActions";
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
      {/* StarRating aligns itself to the top of a row; this keeps it centred on the buttons. */}
      <span className="flex px-1">
        <StarRating
          value={rating}
          onChange={(value) => void track(title, { type: "rating", rating: value })}
          label={getString("titles_your_rating")}
          valueText={rating ? getString("titles_stars", starsOf(rating)) : getString("titles_not_rated")}
          onMedia
        />
      </span>
      <Button type="button" variant="tonal" aria-label={notesLabel} title={notesLabel} onClick={() => setEditingNotes(true)} className={ICON_ACTION}>
        <StickyNote size={18} className={entry?.notes ? "text-primary" : undefined} />
      </Button>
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
