import { useState, type FormEvent } from "react";
import { CheckCircle2, Loader2, Search, Trash2 } from "lucide-react";

import type { LyricsCandidate } from "../../../lib/lyrics/lyricsHelper";
import { getString } from "../../../lib/i18n/index";
import { lyricsSourceLabel, OFFLINE_LYRICS_PROVIDER, OWN_LYRICS_PROVIDER } from "../../../lib/lyrics/offline";
import { LyricsDialog } from "./LyricsDialog";
import { Button } from "../../ui/Button";
import { TextInput } from "../../ui/TextInput";
import { joinIsolated } from "../../../lib/direction";

const preview = (candidate: LyricsCandidate): string =>
  joinIsolated(
    candidate.entries
      .map((e) => e.text.trim())
      .filter(Boolean)
      .slice(0, 2),
    " · ",
  );

/** Searches every source for another title and artist, for a song whose own names find nothing or the wrong lyrics. */
function LyricsSearchFields({
  initialTitle,
  initialArtist,
  onSearch,
}: {
  initialTitle: string;
  initialArtist: string;
  onSearch: (title: string, artist: string) => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [artist, setArtist] = useState(initialArtist);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim()) onSearch(title.trim(), artist.trim());
  };
  return (
    <form onSubmit={submit} className="mb-4 grid gap-2">
      <label className="grid gap-1 text-xs text-chrome-neutral-400">
        {getString("lyrics_search_title")}
        <TextInput value={title} onChange={setTitle} dir="auto" className="h-10 text-sm" />
      </label>
      <label className="grid gap-1 text-xs text-chrome-neutral-400">
        {getString("lyrics_search_artist")}
        <TextInput value={artist} onChange={setArtist} dir="auto" className="h-10 text-sm" />
      </label>
      <Button
        type="submit"
        variant="tonal"
        disabled={!title.trim()}
        className="justify-self-end focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Search size={16} />
        {getString("search")}
      </Button>
    </form>
  );
}

/**
 * Port of Android's LyricsSourcesSheet: every provider's result as it arrives, with a synced badge,
 * under fields to search them for another title and artist.
 */
export function LyricsSourcesDialog({
  candidates,
  isBrowsing,
  currentProviderName,
  initialTitle,
  initialArtist,
  onSearch,
  onDeleteOwn,
  onSelect,
  onClose,
}: {
  candidates: LyricsCandidate[];
  isBrowsing: boolean;
  currentProviderName: string;
  initialTitle: string;
  initialArtist: string;
  onSearch: (title: string, artist: string) => void;
  /** Deletes the lyrics the user wrote or synced for the song. */
  onDeleteOwn: () => void;
  onSelect: (candidate: LyricsCandidate) => void;
  onClose: () => void;
}) {
  return (
    <LyricsDialog title={getString("lyrics_choose_source")} titleId="lyrics-sources-title" onClose={onClose}>
      <LyricsSearchFields initialTitle={initialTitle} initialArtist={initialArtist} onSearch={onSearch} />
      {candidates.length === 0 ? (
        <div className="flex items-center gap-3.5 px-2 py-7 text-sm text-chrome-neutral-400">
          {isBrowsing && <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)]" />}
          {getString(isBrowsing ? "lyrics_searching_sources" : "lyrics_no_sources_found")}
        </div>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {candidates.map((candidate) => {
            const current = candidate.providerName === currentProviderName;
            return (
              <li key={candidate.providerName} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelect(candidate)}
                  className={`flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-4 py-3 text-start transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    current ? "bg-surface-container-highest" : "bg-surface-container-high hover:bg-surface-container-highest"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-chrome-neutral-100">
                        {lyricsSourceLabel(candidate.providerName)}
                      </span>
                      {candidate.providerName === OFFLINE_LYRICS_PROVIDER && (
                        <span className="rounded-full bg-surface-container px-2 py-0.5 text-[11px] font-medium text-chrome-neutral-300">
                          {getString("lyrics_offline_badge")}
                        </span>
                      )}
                      {candidate.synced && (
                        <span className="rounded-full bg-surface-container px-2 py-0.5 text-[11px] font-medium text-[var(--color-primary)]">
                          {getString("lyrics_synced_badge")}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs text-chrome-neutral-400">{preview(candidate)}</span>
                  </span>
                  {current && (
                    <CheckCircle2
                      className="h-5 w-5 shrink-0 text-[var(--color-primary)]"
                      aria-label={getString("lyrics_current_source", lyricsSourceLabel(candidate.providerName))}
                    />
                  )}
                </button>
                {candidate.providerName === OWN_LYRICS_PROVIDER && (
                  <button
                    type="button"
                    onClick={onDeleteOwn}
                    aria-label={getString("lyrics_own_delete")}
                    title={getString("lyrics_own_delete")}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-high hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <Trash2 size={18} />
                  </button>
                )}
              </li>
            );
          })}
          {isBrowsing && (
            <li className="flex justify-center py-2.5">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)]" />
            </li>
          )}
        </ul>
      )}
    </LyricsDialog>
  );
}
