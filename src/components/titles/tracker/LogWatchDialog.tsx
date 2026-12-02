import { useEffect, useState } from "react";

import { addDiaryLine, editDiaryLine, getTitleDiary, type DiaryEntry } from "../../../lib/api/titleTracker";
import { getPlural, getString } from "../../../lib/i18n/index";
import { fromDateInput, ownerIdOf, starsOf, toDateInput } from "../../../lib/titles/diary";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { useUiStore } from "../../../store/useUiStore";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { InfoDialog } from "../../ui/InfoDialog";
import { StarRating } from "../../ui/StarRating";
import { FIELD } from "./fields";

/** The movie or episode a watch is logged for. */
export interface WatchTarget {
  mediaId: string;
  title: string;
  poster: string | null;
  /** Shown under the dialog's title, such as "S2 · E4". */
  subtitle?: string | null;
}

interface LogWatchDialogProps {
  target: WatchTarget;
  /** A diary line to change instead of adding one. */
  editing?: DiaryEntry | null;
  rewatch?: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

type Mode = { kind: "edit"; entry: DiaryEntry } | { kind: "new"; rewatch: boolean };

/** The diary lines of this movie or episode, newest first; empty when they can't be read. */
function useEarlierWatches(mediaId: string, skip: boolean): DiaryEntry[] | null {
  const [lines, setLines] = useState<DiaryEntry[] | null>(skip ? [] : null);
  useEffect(() => {
    if (skip) return;
    let live = true;
    getTitleDiary("all", ownerIdOf(mediaId), 0, 200)
      .then((page) => live && setLines(page.filter((line) => line.mediaId === mediaId)))
      .catch((error) => {
        console.error("Failed to read earlier watches", error);
        if (live) setLines([]);
      });
    return () => {
      live = false;
    };
  }, [mediaId, skip]);
  return lines;
}

/**
 * Adds a watch to the diary, from today or from before, or changes one already there. A movie or
 * episode logged before opens on its latest watch, with a way to log another.
 */
export function LogWatchDialog({ target, editing = null, rewatch = false, onClose, onSaved }: LogWatchDialogProps) {
  const earlier = useEarlierWatches(target.mediaId, editing !== null);
  const [mode, setMode] = useState<Mode | null>(editing ? { kind: "edit", entry: editing } : null);
  if (earlier === null) return null;
  const shown: Mode = mode ?? (earlier[0] ? { kind: "edit", entry: earlier[0] } : { kind: "new", rewatch });
  return (
    <WatchForm
      key={shown.kind === "edit" ? shown.entry.id : "new"}
      target={target}
      editing={shown.kind === "edit" ? shown.entry : null}
      rewatch={shown.kind === "new" && shown.rewatch}
      loggedTimes={earlier.length}
      onLogAnother={editing === null && shown.kind === "edit" ? () => setMode({ kind: "new", rewatch: true }) : undefined}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

interface WatchFormProps extends LogWatchDialogProps {
  /** How often this movie or episode is in the diary already. */
  loggedTimes: number;
  onLogAnother?: () => void;
}

function WatchForm({ target, editing = null, rewatch: startAsRewatch = false, loggedTimes, onLogAnother, onClose, onSaved }: WatchFormProps) {
  const loadLibrary = useTitlesStore((s) => s.loadLibrary);
  const [date, setDate] = useState(toDateInput(editing?.watchedAt ?? Date.now()));
  const [undated, setUndated] = useState(editing ? editing.watchedAt === null : false);
  const [rating, setRating] = useState<number | null>(editing?.rating ?? null);
  const [note, setNote] = useState(editing?.note ?? "");
  const [rewatch, setRewatch] = useState(editing?.rewatch ?? startAsRewatch);
  const [saving, setSaving] = useState(false);
  const watchedAt = undated ? null : fromDateInput(date);
  const valid = undated || (watchedAt !== null && watchedAt <= Date.now() + 86_400_000);

  const save = async () => {
    setSaving(true);
    try {
      const text = note.trim() || null;
      if (editing) await editDiaryLine(editing.id, watchedAt, rating, text);
      else await addDiaryLine({ mediaId: target.mediaId, title: target.title, poster: target.poster, watchedAt, rewatch, rating, note: text });
      await loadLibrary();
      useUiStore.getState().showToast({ message: getString(editing ? "titles_diary_saved" : "titles_diary_added") });
      onSaved?.();
      onClose();
    } catch (error) {
      console.error("Failed to save the watch", error);
      useUiStore.getState().showToast({ variant: "error", message: getString("titles_diary_save_failed") });
      setSaving(false);
    }
  };

  return (
    <InfoDialog
      title={getString(editing ? "titles_diary_edit" : "titles_log_watch")}
      closeLabel={getString("close")}
      onClose={onClose}
      footer={
        <>
          {onLogAnother ? (
            <Button variant="tonal" onClick={onLogAnother} className="me-auto">
              {getString("titles_log_another")}
            </Button>
          ) : null}
          <Button variant="tonal" onClick={onClose}>
            {getString("cancel")}
          </Button>
          <Button onClick={() => void save()} disabled={!valid || saving}>
            {getString("save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="min-w-0">
          <p dir="auto" className="truncate font-medium text-chrome-neutral-100">{target.title}</p>
          {target.subtitle ? <p className="text-sm tabular-nums text-chrome-neutral-400">{target.subtitle}</p> : null}
          {loggedTimes > 0 ? <p className="mt-1 text-sm text-chrome-neutral-400">{getPlural("titles_logged_times", loggedTimes)}</p> : null}
        </div>
        <label className="flex flex-col gap-2 text-sm font-medium text-chrome-neutral-300">
          {getString("titles_diary_date")}
          <input
            type="date"
            value={date}
            max={toDateInput(Date.now())}
            disabled={undated}
            onChange={(event) => setDate(event.target.value)}
            className={`${FIELD} tabular-nums disabled:opacity-50`}
          />
        </label>
        <Checkbox checked={undated} onChange={setUndated} className="text-sm text-chrome-neutral-200">
          {getString("titles_diary_undated")}
        </Checkbox>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-chrome-neutral-300">{getString("titles_your_rating")}</span>
          <StarRating
            value={rating}
            onChange={setRating}
            label={getString("titles_your_rating")}
            valueText={rating ? getString("titles_stars", starsOf(rating)) : getString("titles_not_rated")}
          />
        </div>
        <label className="flex flex-col gap-2 text-sm font-medium text-chrome-neutral-300">
          {getString("titles_diary_note")}
          <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={4000} rows={4} dir="auto" className={`${FIELD} resize-y`} />
        </label>
        {editing ? null : (
          <Checkbox checked={rewatch} onChange={setRewatch} className="text-sm text-chrome-neutral-200">
            {getString("titles_diary_rewatch")}
          </Checkbox>
        )}
      </div>
    </InfoDialog>
  );
}
