import { create } from "zustand";

import type { LyricsEntry, LyricsResult } from "../lib/lyrics/types";
import {
  applyManualLyrics,
  forceRefresh,
  getAllLyrics,
  getLyrics,
  type LyricsCandidate,
  type LyricsRequest,
} from "../lib/lyrics/lyricsHelper";
import {
  getOfflineLyrics,
  OFFLINE_LYRICS_PROVIDER,
  onOfflineLyrics,
  OWN_LYRICS_PROVIDER,
  parseOfflineLyrics,
  type OfflineLyrics,
} from "../lib/lyrics/offline";
import { deleteOwnLyrics, ownLyricsText, saveOwnLyrics } from "../lib/lyrics/ownLyrics";
import { useUiStore } from "./useUiStore";
import { getLyricsSourceChoice, setLyricsSourceChoice } from "../lib/lyrics/sourceChoice";
import { clearSyncOffset, saveSyncOffset, savedSyncOffset } from "../lib/lyrics/syncOffsets";
import { isAbortError } from "../lib/lyrics/inFlight";
import { entriesAreSynced, lyricsQuality } from "../lib/lyrics/sync";
import { getString } from "../lib/i18n/index";
import { isLocalMediaId } from "../lib/localMediaId";

export interface LyricsView {
  entries: LyricsEntry[];
  /** The text of unsynced lyrics, one line per row. */
  plain: string | null;
  isSynced: boolean;
  providerName: string;
  /** The credit the lyrics' source asks to be shown, such as "Source: Musixmatch". */
  source: string | null;
  loading: boolean;
}

/** The lyrics timing nudge is clamped to half a minute either way, as on Android. */
export const MAX_SYNC_OFFSET_MS = 30_000;

interface LyricsStore extends LyricsView {
  /** The song these lyrics belong to. */
  videoId: string | null;
  request: LyricsRequest | null;
  /** Positive shows the lines sooner. Kept for each song once the user nudges it. */
  syncOffsetMs: number;
  /** The offset a downloaded song's `.lrc` file asked for, which goes with its lyrics. */
  fileOffsetMs: number;
  showSyncControls: boolean;
  /** A dialog from the lyrics menu covers the lyrics, so they hold still under it. */
  covered: boolean;
  candidates: LyricsCandidate[];
  isBrowsing: boolean;
  /** Choose lyrics source is open, from the lyrics menu or the empty lyrics' Search button. */
  sourcesOpen: boolean;
  /** `onSettled` runs once this song's lookup has ended, unless another took its place. */
  load: (request: LyricsRequest, onSettled?: () => void) => void;
  refresh: () => void;
  clear: () => void;
  adjustSyncOffset: (deltaMs: number) => void;
  resetSyncOffset: () => void;
  setShowSyncControls: (show: boolean) => void;
  setCovered: (covered: boolean) => void;
  /** Every source's lyrics for the song, or for a title and artist the user typed. */
  browseCandidates: (title?: string, artist?: string) => void;
  cancelBrowse: () => void;
  openSources: () => void;
  closeSources: () => void;
  applyCandidate: (candidate: LyricsCandidate) => void;
  /** Saves the text as the song's own lyrics, shown ahead of every source. */
  applyEdited: (text: string) => void;
  /** Deletes the song's own lyrics; if they were showing, the sources are asked again. */
  deleteOwn: () => void;
}

export const EMPTY_LYRICS: LyricsView = {
  entries: [],
  plain: null,
  isSynced: false,
  providerName: "",
  source: null,
  loading: false,
};

const OFFLINE_PROVIDER = OFFLINE_LYRICS_PROVIDER;

function viewOf(result: LyricsResult): LyricsView {
  const synced = entriesAreSynced(result.entries);
  return {
    entries: result.entries,
    plain: synced ? null : result.entries.map((e) => e.text).join("\n"),
    isSynced: synced,
    providerName: result.provider,
    source: result.source ?? null,
    loading: false,
  };
}

let lookup: AbortController | null = null;
let browse: AbortController | null = null;

const SESSION_RESET = { syncOffsetMs: 0, fileOffsetMs: 0, showSyncControls: false, candidates: [], isBrowsing: false, sourcesOpen: false };

/** A new song starts from the offset the user saved for it, if any. */
const sessionFor = (videoId: string) => ({ ...SESSION_RESET, syncOffsetMs: savedSyncOffset(videoId) ?? 0 });

/** The offset still follows a downloaded file's own, because nobody nudged it. */
const followsFile = (videoId: string, current: { syncOffsetMs: number; fileOffsetMs: number }) =>
  savedSyncOffset(videoId) === null && current.syncOffsetMs === current.fileOffsetMs;

/** Saved lyrics, with their file's offset as the starting nudge unless one was already set. */
function offlineView(videoId: string, lyrics: OfflineLyrics, current: { syncOffsetMs: number; fileOffsetMs: number }) {
  const untouched = followsFile(videoId, current);
  return {
    ...viewOf({ entries: lyrics.entries, provider: lyrics.provider }),
    fileOffsetMs: lyrics.offsetMs,
    ...(untouched ? { syncOffsetMs: lyrics.offsetMs } : {}),
  };
}

export const useLyricsStore = create<LyricsStore>((set, get) => {
  const run = (request: LyricsRequest, onSettled?: () => void) => {
    lookup?.abort();
    browse?.abort();
    const controller = new AbortController();
    lookup = controller;
    const offline = getOfflineLyrics(request.videoId);
    // As on Android, a file's own lyrics are all it gets: its name never goes to a provider.
    if (isLocalMediaId(request.videoId)) {
      lookup = null;
      const session = sessionFor(request.videoId);
      set({
        videoId: request.videoId,
        request,
        ...session,
        ...(offline ? offlineView(request.videoId, offline, session) : EMPTY_LYRICS),
      });
      onSettled?.();
      return;
    }
    const choice = getLyricsSourceChoice(request.videoId);
    const showSaved = offline !== null && choice !== "online";
    const sameSong = get().videoId === request.videoId;
    const session = sameSong ? get() : sessionFor(request.videoId);
    set({
      videoId: request.videoId,
      request,
      ...(sameSong ? {} : session),
      ...(showSaved ? offlineView(request.videoId, offline, session) : { ...EMPTY_LYRICS, loading: true }),
    });
    // The user chose the copy saved with the download: no lookup at all.
    if (showSaved && choice === "downloaded") {
      lookup = null;
      onSettled?.();
      return;
    }

    const present = (result: LyricsResult | null) => {
      const shown = get();
      if (result && result.entries === shown.entries) {
        if (shown.loading) set({ loading: false });
        return;
      }
      // Lyrics saved with a download stay unless the providers found something better.
      if (
        shown.providerName === OFFLINE_PROVIDER &&
        result?.provider !== OWN_LYRICS_PROVIDER &&
        lyricsQuality(result?.entries ?? []) <= lyricsQuality(shown.entries)
      ) {
        return;
      }
      // The file's offset belonged to the saved lyrics, not to the ones replacing them.
      const offset = followsFile(request.videoId, shown) ? { syncOffsetMs: 0, fileOffsetMs: 0 } : { fileOffsetMs: 0 };
      set({ ...(result ? viewOf(result) : EMPTY_LYRICS), ...(shown.providerName === OFFLINE_PROVIDER ? offset : {}) });
    };

    getLyrics(request, controller.signal, (answer) => {
      if (lookup === controller) present(answer);
    }).then(
      (result) => {
        if (lookup !== controller) return;
        lookup = null;
        present(result);
        onSettled?.();
      },
      (error: unknown) => {
        if (lookup !== controller || isAbortError(error)) return;
        lookup = null;
        const saved = getOfflineLyrics(request.videoId);
        set((s) => (s.providerName === OFFLINE_PROVIDER ? {} : saved ? offlineView(request.videoId, saved, s) : { ...EMPTY_LYRICS }));
        onSettled?.();
      },
    );
  };

  // The timing nudge stays: it belongs to the song, not to one source's lyrics.
  const showManual = (entries: LyricsEntry[], providerName: string) => {
    const { videoId } = get();
    if (!videoId || entries.length === 0) return;
    lookup?.abort();
    lookup = null;
    applyManualLyrics(videoId, entries, providerName);
    set(viewOf({ entries, provider: providerName }));
  };

  return {
    ...EMPTY_LYRICS,
    ...SESSION_RESET,
    covered: false,
    videoId: null,
    request: null,
    load: run,
    refresh: () => {
      const { request } = get();
      if (!request) return;
      // A refresh asks the providers again, so the song goes back to choosing automatically.
      setLyricsSourceChoice(request.videoId, null);
      forceRefresh(request.videoId);
      run(request);
    },
    clear: () => {
      lookup?.abort();
      lookup = null;
      browse?.abort();
      browse = null;
      set({ ...EMPTY_LYRICS, ...SESSION_RESET, videoId: null, request: null });
    },
    adjustSyncOffset: (deltaMs) => {
      const { videoId, syncOffsetMs } = get();
      const next = Math.max(-MAX_SYNC_OFFSET_MS, Math.min(MAX_SYNC_OFFSET_MS, syncOffsetMs + deltaMs));
      set({ syncOffsetMs: next });
      if (videoId) saveSyncOffset(videoId, next);
    },
    resetSyncOffset: () => {
      const { videoId } = get();
      set({ syncOffsetMs: 0 });
      if (videoId) clearSyncOffset(videoId);
    },
    setShowSyncControls: (show) => set({ showSyncControls: show }),
    setCovered: (covered) => set({ covered }),
    browseCandidates: (title, artist) => {
      const { request: song } = get();
      if (!song || isLocalMediaId(song.videoId)) return;
      // Typed names stand for another song than the one the album belongs to; the duration
      // still keeps out lyrics of a different length.
      const typedTitle = title?.trim();
      const request = typedTitle ? { ...song, title: typedTitle, artist: artist?.trim() ?? "", album: null } : song;
      browse?.abort();
      const controller = new AbortController();
      browse = controller;
      // The copy saved with the download is always offered first, next to every provider.
      const saved = getOfflineLyrics(request.videoId);
      set({
        isBrowsing: true,
        candidates: saved
          ? [{ providerName: OFFLINE_PROVIDER, entries: saved.entries, synced: entriesAreSynced(saved.entries) }]
          : [],
      });
      // The user's own lyrics go ahead of both.
      void ownLyricsText(request.videoId).then((text) => {
        const entries = text ? parseOfflineLyrics(text) : [];
        // The sources can all answer first, so only a newer browse or a cancel stops this one.
        if (controller.signal.aborted || get().videoId !== request.videoId || entries.length === 0) return;
        set((s) => ({
          candidates: [{ providerName: OWN_LYRICS_PROVIDER, entries, synced: entriesAreSynced(entries) }, ...s.candidates],
        }));
      });
      void getAllLyrics(
        request,
        (candidate) => {
          if (browse === controller) set((s) => ({ candidates: [...s.candidates, candidate] }));
        },
        controller.signal,
      ).finally(() => {
        // Only the browse that is still current may clear the flag.
        if (browse === controller) {
          browse = null;
          set({ isBrowsing: false });
        }
      });
    },
    cancelBrowse: () => {
      browse?.abort();
      browse = null;
      set({ isBrowsing: false });
    },
    openSources: () => {
      const { request } = get();
      if (!request || isLocalMediaId(request.videoId)) return;
      set({ sourcesOpen: true });
      get().browseCandidates();
    },
    closeSources: () => {
      get().cancelBrowse();
      set({ sourcesOpen: false });
    },
    applyCandidate: (candidate) => {
      const { videoId, candidates, providerName } = get();
      if (!videoId) return;
      const saved = getOfflineLyrics(videoId);
      if (candidate.providerName === OWN_LYRICS_PROVIDER) {
        lookup?.abort();
        lookup = null;
        setLyricsSourceChoice(videoId, null);
        set(viewOf({ entries: candidate.entries, provider: OWN_LYRICS_PROVIDER }));
        return;
      }
      if (candidate.providerName === OFFLINE_PROVIDER) {
        if (!saved) return;
        lookup?.abort();
        lookup = null;
        setLyricsSourceChoice(videoId, "downloaded");
        set((s) => ({ ...offlineView(videoId, saved, s), loading: false }));
        return;
      }
      // The song's own lyrics stay saved, and in this list, for the user to switch back to.
      const hasOwn = providerName === OWN_LYRICS_PROVIDER || candidates.some((c) => c.providerName === OWN_LYRICS_PROVIDER);
      if (saved || hasOwn) setLyricsSourceChoice(videoId, "online");
      showManual(candidate.entries, candidate.providerName);
    },
    applyEdited: (text) => {
      const { videoId } = get();
      const entries = parseOfflineLyrics(text);
      if (!videoId || entries.length === 0) return;
      // A library file's lyrics come from its own file, so an edit holds for this session only.
      if (isLocalMediaId(videoId)) {
        set(viewOf({ entries, provider: OWN_LYRICS_PROVIDER }));
        return;
      }
      lookup?.abort();
      lookup = null;
      const before = get();
      set(viewOf({ entries, provider: OWN_LYRICS_PROVIDER }));
      saveOwnLyrics(videoId, text).catch(() => {
        if (get().videoId === videoId && get().providerName === OWN_LYRICS_PROVIDER) {
          set({
            entries: before.entries,
            plain: before.plain,
            isSynced: before.isSynced,
            providerName: before.providerName,
            source: before.source,
          });
        }
        useUiStore.getState().showToast({ variant: "error", message: getString("lyrics_own_save_failed") });
      });
    },
    deleteOwn: () => {
      const { videoId, providerName } = get();
      if (!videoId) return;
      deleteOwnLyrics(videoId).then(
        () => {
          if (get().videoId !== videoId) return;
          set((s) => ({ candidates: s.candidates.filter((c) => c.providerName !== OWN_LYRICS_PROVIDER) }));
          if (providerName === OWN_LYRICS_PROVIDER) get().refresh();
        },
        () => useUiStore.getState().showToast({ variant: "error", message: getString("lyrics_own_delete_failed") }),
      );
    },
  };
});

onOfflineLyrics((videoId, lyrics) => {
  const state = useLyricsStore.getState();
  if (state.videoId !== videoId) return;
  if (isLocalMediaId(videoId)) {
    useLyricsStore.setState(offlineView(videoId, lyrics, state));
    return;
  }
  const choice = getLyricsSourceChoice(videoId);
  if (choice === "downloaded") {
    lookup?.abort();
    lookup = null;
    useLyricsStore.setState({ ...offlineView(videoId, lyrics, state), loading: false });
    return;
  }
  // With the providers chosen, the saved copy only fills in when they found nothing.
  if (choice === "online" && (state.loading || state.entries.length > 0)) return;
  if (state.providerName === OWN_LYRICS_PROVIDER) return;
  if (lyricsQuality(lyrics.entries) <= lyricsQuality(state.entries)) return;
  useLyricsStore.setState(offlineView(videoId, lyrics, state));
});
