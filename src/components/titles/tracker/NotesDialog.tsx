import { useState } from "react";

import type { TitleSummary } from "../../../lib/api/titles";
import { getString } from "../../../lib/i18n/index";
import { useTitlesStore } from "../../../store/useTitlesStore";
import { Button } from "../../ui/Button";
import { InfoDialog } from "../../ui/InfoDialog";
import { FIELD } from "./fields";

const MAX_NOTE_CHARS = 4000;

/** The viewer's own notes on a movie or show. */
export function NotesDialog({ title, notes, onClose }: { title: TitleSummary; notes: string | null; onClose: () => void }) {
  const track = useTitlesStore((s) => s.track);
  const [text, setText] = useState(notes ?? "");
  const save = () => {
    void track(title, { type: "notes", notes: text.trim() || null });
    onClose();
  };
  return (
    <InfoDialog
      title={getString("titles_notes_title")}
      closeLabel={getString("close")}
      onClose={onClose}
      footer={
        <>
          <Button variant="tonal" onClick={onClose}>
            {getString("cancel")}
          </Button>
          <Button onClick={save}>{getString("save")}</Button>
        </>
      }
    >
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={MAX_NOTE_CHARS}
        rows={8}
        dir="auto"
        aria-label={getString("titles_notes_title")}
        placeholder={getString("titles_notes_placeholder")}
        className={`${FIELD} resize-y`}
      />
    </InfoDialog>
  );
}
