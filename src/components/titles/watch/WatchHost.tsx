import { useCallback, useEffect, useRef, useState } from "react";

import { normalizeBackendError } from "../../../lib/api/errors";
import { openResolvedStream, type RankedStream } from "../../../lib/api/mediaExt";
import type { SkipMark } from "../../../lib/api/titles";
import { openSavedTitle, type SavedTitle } from "../../../lib/api/titleDownloads";
import { getString } from "../../../lib/i18n/index";
import { SETTINGS } from "../../../lib/settings/schema";
import { hidesFiller } from "../../../lib/titles/filler";
import { nextEpisodeOf } from "../../../lib/titles/nextEpisode";
import { resumeAtSec } from "../../../lib/titles/resume";
import { useTitlesEnabled } from "../../../lib/titles/useTitlesEnabled";
import { useSearchOptions } from "../../../lib/titles/useSearchOptions";
import { AUTOPLAY_GRACE_MS, dropWarmed, pickKeepingUp, takeWarmed, warmStreamAhead } from "../../../lib/titles/streamWarmup";
import { useTitleStreams } from "../../../lib/titles/useTitleStreams";
import { useSavedCopy } from "../../../lib/titles/useSavedCopy";
import { useLocalFileSource } from "../../../lib/titles/useLocalFileSource";
import { useBoolPref } from "../../../lib/usePreference";
import { titleKey, useTitlesStore } from "../../../store/useTitlesStore";
import { useTitlePlayerStore } from "../../../store/useTitlePlayerStore";
import { useTitleWatchStore, type WatchRequest } from "../../../store/useTitleWatchStore";
import { useUiStore } from "../../../store/useUiStore";
import { SourcePicker } from "./SourcePicker";

async function nextRequest(request: WatchRequest): Promise<WatchRequest | null> {
  if (!request.episode) return null;
  const next = await nextEpisodeOf(request.tmdb, request.episode.season, request.episode.number, hidesFiller()).catch(() => null);
  if (!next) return null;
  return {
    ...request,
    mediaId: next.mediaId,
    detail: getString("titles_episode_detail", next.season, next.episode.number, next.episode.name || getString("titles_episode_number", next.episode.number)),
    episode: { season: next.season, number: next.episode.number },
  };
}

/** The subtitle language to show over a saved copy: the first saved one not in its audio language. */
function savedSubtitleLang(saved: SavedTitle): string | null {
  try {
    const files = JSON.parse(saved.subtitlesJson) as Array<{ lang: string; forced: boolean }>;
    return files.find((file) => file.lang && !file.forced && file.lang !== saved.audioLang)?.lang ?? null;
  } catch {
    return null;
  }
}

function WatchSession({ request }: { request: WatchRequest }) {
  const [autoplay] = useBoolPref(SETTINGS.TITLES_AUTOPLAY_BEST, true);
  const options = useSearchOptions();
  // A saved copy plays from disk; "search online" from the player, or a copy that won't open, searches.
  const saved = useSavedCopy(request.mediaId);
  // Then the viewer's own file, when one is matched and its drive is connected.
  const local = useLocalFileSource(request.mediaId, saved === undefined ? undefined : saved !== null);
  const [online, setOnline] = useState(false);
  const offline = online ? null : saved;
  const fromFile = online ? null : local;
  const deciding = saved === undefined || local === undefined;
  const { resolveId, update, error, firstStreamAt, retry } = useTitleStreams(deciding || offline || fromFile ? null : request.mediaId, options);
  // A search started from the player fills its source list instead of showing the picker.
  const playingHere = useTitlePlayerStore((s) => s.playing?.mediaId === request.mediaId);
  const searchRound = useTitlePlayerStore((s) => s.searchRound);
  const dismiss = useTitleWatchStore((s) => s.dismiss);
  const [opening, setOpening] = useState<number | null>(null);
  const [graceOver, setGraceOver] = useState(false);
  const autoplayed = useRef(false);

  const play = useCallback(
    async (stream: RankedStream) => {
      if (!resolveId || !update) return;
      setOpening(stream.id);
      try {
        const titles = useTitlesStore.getState();
        await titles.loadProgress(request.kind, request.tmdb);
        const rows = useTitlesStore.getState().progress[titleKey(request.kind, request.tmdb)];
        // A stream the title's page opened and started fetching ahead plays at once.
        const ahead = takeWarmed(resolveId, stream.id);
        const open = ahead ? ahead.catch(() => openResolvedStream(resolveId, stream.id)) : openResolvedStream(resolveId, stream.id);
        const [opened, next] = await Promise.all([open, nextRequest(request)]);
        useTitlePlayerStore.getState().open({
          mediaId: request.mediaId,
          kind: request.kind,
          tmdb: request.tmdb,
          title: request.title,
          detail: request.detail,
          stream: opened,
          startAtSec: resumeAtSec(rows?.find((row) => row.mediaId === request.mediaId)),
          resolveId,
          streamId: stream.id,
          sources: { resolveId, streams: update.streams, external: update.external, done: update.done },
          tried: [],
          next,
          audioLang: update.preferredAudio,
          subtitleLang: update.preferredSubtitles,
        });
      } catch (caught) {
        const kind = normalizeBackendError(caught).kind;
        useUiStore.getState().showToast({
          variant: "error",
          message: getString(kind === "streamExpired" ? "titles_sources_expired" : "titles_sources_open_failed"),
        });
      } finally {
        setOpening(null);
      }
    },
    [resolveId, update, request],
  );

  const openedSaved = useRef(false);
  useEffect(() => {
    if (!offline || openedSaved.current) return;
    openedSaved.current = true;
    // Nothing found online later may take over the saved copy.
    autoplayed.current = true;
    void (async () => {
      try {
        const titles = useTitlesStore.getState();
        await titles.loadProgress(request.kind, request.tmdb);
        const rows = useTitlesStore.getState().progress[titleKey(request.kind, request.tmdb)];
        const [opened, next] = await Promise.all([openSavedTitle(request.mediaId), nextRequest(request).catch(() => null)]);
        useTitlePlayerStore.getState().open({
          mediaId: request.mediaId,
          kind: request.kind,
          tmdb: request.tmdb,
          title: request.title,
          detail: request.detail,
          stream: opened.stream,
          startAtSec: resumeAtSec(rows?.find((row) => row.mediaId === request.mediaId)),
          resolveId: "",
          streamId: -1,
          sources: { resolveId: "", streams: [], external: [], done: true },
          tried: [],
          next,
          audioLang: offline.audioLang,
          subtitleLang: savedSubtitleLang(offline),
          saved: { source: opened.source, skips: Array.isArray(opened.skips) ? (opened.skips as SkipMark[]) : [] },
        });
      } catch {
        useUiStore.getState().showToast({ variant: "error", message: getString("titles_download_open_failed") });
        autoplayed.current = false;
        setOnline(true);
      }
    })();
  }, [offline, request]);

  const openedFile = useRef(false);
  useEffect(() => {
    if (!fromFile || openedFile.current) return;
    openedFile.current = true;
    autoplayed.current = true;
    void (async () => {
      const titles = useTitlesStore.getState();
      await titles.loadProgress(request.kind, request.tmdb);
      const rows = useTitlesStore.getState().progress[titleKey(request.kind, request.tmdb)];
      const next = await nextRequest(request).catch(() => null);
      useTitlePlayerStore.getState().open({
        mediaId: request.mediaId,
        kind: request.kind,
        tmdb: request.tmdb,
        title: request.title,
        detail: request.detail,
        stream: fromFile.stream,
        startAtSec: resumeAtSec(rows?.find((row) => row.mediaId === request.mediaId)),
        resolveId: "",
        streamId: -1,
        sources: { resolveId: "", streams: [], external: [], done: true },
        tried: [],
        next,
        audioLang: null,
        subtitleLang: null,
        localFile: { fileName: fromFile.fileName, sizeBytes: fromFile.sizeBytes },
      });
    })();
  }, [fromFile, request]);

  const count = update?.streams.length ?? 0;
  // The wait counts from the first stream, even when the title's page found it before Play.
  useEffect(() => {
    if (firstStreamAt === null) {
      setGraceOver(false);
      return;
    }
    const timer = window.setTimeout(() => setGraceOver(true), Math.max(0, firstStreamAt + AUTOPLAY_GRACE_MS - Date.now()));
    return () => window.clearTimeout(timer);
  }, [firstStreamAt]);
  // Without autoplay the best match is opened and fetched ahead while the list is read.
  const best = update?.streams[0];
  useEffect(() => {
    if (autoplay || playingHere || !resolveId || !best || !(update?.done || graceOver)) return;
    const rows = useTitlesStore.getState().progress[titleKey(request.kind, request.tmdb)];
    void warmStreamAhead(resolveId, best.id, resumeAtSec(rows?.find((row) => row.mediaId === request.mediaId)), options.maxHeight);
  }, [autoplay, playingHere, resolveId, best, update?.done, graceOver, request, options.maxHeight]);
  // What was opened ahead and never played is closed with the search.
  useEffect(() => {
    if (!resolveId) return;
    return () => dropWarmed(resolveId);
  }, [resolveId]);
  // Bumped when the viewer picks or leaves, so an autoplay still timing streams stands down.
  const autoplayRun = useRef(0);
  useEffect(() => () => void autoplayRun.current++, []);
  // Autoplay warms the best matches in turn and plays the first that downloads as fast as it plays.
  useEffect(() => {
    const streams = update?.streams;
    if (!autoplay || autoplayed.current || !resolveId || !streams?.length || opening !== null) return;
    if (!update?.done && !graceOver) return;
    autoplayed.current = true;
    const run = ++autoplayRun.current;
    void (async () => {
      await useTitlesStore.getState().loadProgress(request.kind, request.tmdb);
      const rows = useTitlesStore.getState().progress[titleKey(request.kind, request.tmdb)];
      const startSec = resumeAtSec(rows?.find((row) => row.mediaId === request.mediaId));
      const picked = await pickKeepingUp(resolveId, streams, startSec, options.maxHeight, (stream) => {
        if (run === autoplayRun.current) setOpening(stream.id);
      });
      if (run === autoplayRun.current && picked) void play(picked);
    })();
  }, [autoplay, resolveId, update, graceOver, opening, play, request, options.maxHeight]);

  // Streams from slower sources become fallbacks for the stream already playing.
  useEffect(() => {
    if (playingHere && resolveId && update?.resolveId === resolveId) {
      useTitlePlayerStore.getState().setSources({ resolveId, streams: update.streams, external: update.external, done: update.done });
    }
  }, [playingHere, resolveId, update]);

  const firstRound = useRef(searchRound);
  useEffect(() => {
    if (searchRound === firstRound.current) return;
    if (offline || fromFile) setOnline(true);
    else retry();
  }, [searchRound, retry, offline, fromFile]);

  if (playingHere || deciding || offline || fromFile) return null;
  return (
    <SourcePicker
      title={request.title}
      detail={request.detail}
      update={update}
      error={error}
      opening={opening}
      autoplayPending={autoplay && !autoplayed.current && count > 0 && !update?.done}
      onPick={(stream) => {
        autoplayed.current = true;
        autoplayRun.current++;
        void play(stream);
      }}
      onRetry={() => {
        autoplayed.current = false;
        autoplayRun.current++;
        retry();
      }}
      onClose={dismiss}
    />
  );
}

/** Finds streams for what the user chose to watch, then hands the best one to the player. */
export function WatchHost() {
  const enabled = useTitlesEnabled();
  const request = useTitleWatchStore((s) => s.request);
  if (!enabled || !request) return null;
  return <WatchSession key={request.mediaId} request={request} />;
}
