import { useState } from "react";
import { Repeat, StickyNote } from "lucide-react";

import type { TitleSummary } from "../../../lib/api/titles";
import { getPlural, getString } from "../../../lib/i18n/index";
import { starsOf } from "../../../lib/titles/diary";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { StarRating } from "../../ui/StarRating";
import { NotesDialog } from "./NotesDialog";
import { useTrackedEntry } from "./useStatusActions";

const CHIP =
  "inline-flex items-center gap-1.5 rounded-full bg-chrome-black/40 px-3 py-1 text-sm font-medium text-chrome-white/85 transition-colors duration-200 ease-out hover:bg-chrome-black/60 hover:text-chrome-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** Under a title's actions: the viewer's rating, their notes and how often they rewatched it. */
export function TitleTrackRow({ title, onRewatch }: { title: TitleSummary; onRewatch: () => void }) {
  const entry = useTrackedEntry(title.id);
  const track = useTitlesStore((s) => s.track);
  const [editingNotes, setEditingNotes] = useState(false);
  const rating = entry?.rating ?? null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <StarRating
        value={rating}
        onChange={(value) => void track(title, { type: "rating", rating: value })}
        label={getString("titles_your_rating")}
        valueText={rating ? getString("titles_stars", starsOf(rating)) : getString("titles_not_rated")}
        onMedia
      />
      <button type="button" onClick={() => setEditingNotes(true)} className={CHIP}>
        <StickyNote size={14} />
        {getString(entry?.notes ? "titles_notes_edit" : "titles_notes_add")}
      </button>
      {entry && entry.rewatches > 0 ? (
        <button type="button" onClick={onRewatch} title={getString("titles_log_rewatch")} className={CHIP}>
          <Repeat size={14} />
          {getPlural("titles_rewatched", entry.rewatches)}
        </button>
      ) : null}
      {editingNotes ? <NotesDialog title={title} notes={entry?.notes ?? null} onClose={() => setEditingNotes(false)} /> : null}
    </div>
  );
}
