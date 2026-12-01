import { useCallback, useEffect, useRef, useState } from "react";

import { normalizeBackendError } from "../../../lib/api/errors";
import { openResolvedStream, type RankedStream } from "../../../lib/api/mediaExt";
import { getString } from "../../../lib/i18n/index";
import { SETTINGS } from "../../../lib/settings/schema";
import { nextEpisodeOf } from "../../../lib/titles/nextEpisode";
import { resumeAtSec } from "../../../lib/titles/resume";
import { useTitlesEnabled } from "../../../lib/titles/useTitlesEnabled";
import { useSearchOptions } from "../../../lib/titles/useSearchOptions";
import { useTitleStreams } from "../../../lib/titles/useTitleStreams";
import { useBoolPref } from "../../../lib/usePreference";
import { titleKey, useTitlesStore } from "../../../store/useTitlesStore";
import { useTitlePlayerStore } from "../../../store/useTitlePlayerStore";
import { useTitleWatchStore, type WatchRequest } from "../../../store/useTitleWatchStore";
import { useUiStore } from "../../../store/useUiStore";
import { SourcePicker } from "./SourcePicker";

/** How long autoplay waits after the first stream for slower, possibly better, sources. */
const AUTOPLAY_GRACE_MS = 4_000;
async function nextRequest(request: WatchRequest): Promise<WatchRequest | null> {
  if (!request.episode) return null;
  const next = await nextEpisodeOf(request.tmdb, request.episode.season, request.episode.number).catch(() => null);
  if (!next) return null;
  return {
    ...request,
    mediaId: next.mediaId,
    detail: getString("titles_episode_detail", next.season, next.episode.number, next.episode.name || getString("titles_episode_number", next.episode.number)),
    episode: { season: next.season, number: next.episode.number },
  };
}

function WatchSession({ request }: { request: WatchRequest }) {
  const [autoplay] = useBoolPref(SETTINGS.TITLES_AUTOPLAY_BEST, true);
  const { resolveId, update, error, retry } = useTitleStreams(request.mediaId, useSearchOptions());
  // A search started from the player fills its source list instead of showing the picker.
  const playingHere = useTitlePlayerStore((s) => s.playing?.mediaId === request.mediaId);
  const searchRound = useTitlePlayerStore((s) => s.searchRound);
  const dismiss = useTitleWatchStore((s) => s.dismiss);
  const [opening, setOpening] = useState<number | null>(null);
  const [firstSeenAt, setFirstSeenAt] = useState<number | null>(null);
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
        const [opened, next] = await Promise.all([openResolvedStream(resolveId, stream.id), nextRequest(request)]);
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

  const count = update?.streams.length ?? 0;
  useEffect(() => {
    if (count > 0 && firstSeenAt === null) setFirstSeenAt(Date.now());
  }, [count, firstSeenAt]);
  useEffect(() => {
    if (firstSeenAt === null) return;
    const timer = window.setTimeout(() => setGraceOver(true), AUTOPLAY_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, [firstSeenAt]);
  useEffect(() => {
    const best = update?.streams[0];
    if (!autoplay || autoplayed.current || !best || opening !== null) return;
    if (update.done || graceOver) {
      autoplayed.current = true;
      void play(best);
    }
  }, [autoplay, update, graceOver, opening, play]);

  // Streams from slower sources become fallbacks for the stream already playing.
  useEffect(() => {
    if (playingHere && resolveId && update?.resolveId === resolveId) {
      useTitlePlayerStore.getState().setSources({ resolveId, streams: update.streams, external: update.external, done: update.done });
    }
  }, [playingHere, resolveId, update]);

  const firstRound = useRef(searchRound);
  useEffect(() => {
    if (searchRound !== firstRound.current) retry();
  }, [searchRound, retry]);

  if (playingHere) return null;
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
        void play(stream);
      }}
      onRetry={() => {
        autoplayed.current = false;
        setFirstSeenAt(null);
        setGraceOver(false);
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
