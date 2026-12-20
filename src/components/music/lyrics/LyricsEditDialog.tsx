import { useState } from "react";

import { getString } from "../../../lib/i18n/index";
import { syncLines } from "../../../lib/lyrics/tapSync";
import { LyricsDialog } from "./LyricsDialog";

/**
 * Port of Android's LyricsEditDialog: the lyrics as LRC text, saved as the song's own lyrics. With
 * no lyrics to start from it is Write lyrics, for a song no source has.
 */
export function LyricsEditDialog({
  initialText,
  onApply,
  onSync,
  onClose,
}: {
  initialText: string;
  onApply: (text: string) => void;
  /** Times the lines by hand while the song plays; null where there is no song to play. */
  onSync: ((lines: string[]) => void) | null;
  onClose: () => void;
}) {
  const [text, setText] = useState(initialText);
  const title = getString(initialText.trim() ? "lyrics_edit" : "lyrics_write");
  return (
    <LyricsDialog
      title={title}
      titleId="lyrics-edit-title"
      onClose={onClose}
      footer={
        <>
          {onSync && (
            <button
              type="button"
              disabled={syncLines(text).length === 0}
              onClick={() => {
                onSync(syncLines(text));
                onClose();
              }}
              className="me-auto rounded-full bg-surface-container-high px-4 py-2 text-sm font-medium text-chrome-neutral-200 transition-colors hover:bg-surface-container-highest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40"
            >
              {getString("lyrics_sync")}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-surface-container-high px-4 py-2 text-sm font-medium text-chrome-neutral-200 transition-colors hover:bg-surface-container-highest"
          >
            {getString("cancel")}
          </button>
          <button
            type="button"
            disabled={!text.trim()}
            onClick={() => {
              onApply(text);
              onClose();
            }}
            className="rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-[var(--color-on-primary)] transition-opacity disabled:opacity-40"
          >
            {getString("save")}
          </button>
        </>
      }
    >
      <p id="lyrics-edit-hint" className="mb-2 text-xs text-chrome-neutral-400">
        {getString("lyrics_write_hint")}
      </p>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        spellCheck={false}
        dir="auto"
        aria-label={title}
        aria-describedby="lyrics-edit-hint"
        className="h-80 w-full resize-none rounded-lg border border-chrome-neutral-800 bg-surface-container-low p-3 font-mono text-xs leading-relaxed text-chrome-neutral-200 outline-none focus:border-chrome-neutral-600"
      />
    </LyricsDialog>
  );
}
