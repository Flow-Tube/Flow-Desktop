import { useCallback, useMemo } from "react";

import type { SongItem } from "../../types/music";
import type { Rgb } from "../../lib/useDominantColor";
import type { LyricsAlign } from "../../lib/lyrics/display/presentation";
import { useLyrics } from "../../lib/lyrics/useLyrics";
import { useVideoFittedLyrics } from "../../lib/lyrics/videoTiming";
import type { LyricsEntry } from "../../lib/lyrics/types";
import { useLyricsStore } from "../../store/useLyricsStore";
import { isLocalMediaId } from "../../lib/localMediaId";
import { useMusicPlayerStore } from "../../store/useMusicPlayerStore";
import { useBoolPref, usePreference } from "../../lib/usePreference";
import { useLyricsAnimation, useLyricsGlow } from "../../lib/lyrics/useLyricsLook";
import { useKeepScreenOn } from "../../lib/useKeepScreenOn";
import { SETTINGS } from "../../lib/settings/schema";
import { useTheme } from "../../lib/useTheme";
import { LyricsPanel } from "./lyrics/LyricsPanel";
import { LyricsSyncOffsetRow } from "./lyrics/LyricsSyncOffsetRow";

export { LyricsActionsMenu } from "./lyrics/LyricsActionsMenu";

/**
 * Android's LARGE (44) and PANE (30) lyric sizes, in CSS px: the full-bleed view reads from a
 * distance like a tablet's, the side pane is narrower than a phone.
 */
const NO_LINES: LyricsEntry[] = [];

const TEXT_SIZE = { full: 44, pane: 30 } as const;
/** A full-width desktop window would make lines too long to read, so rows stop growing here. */
const MAX_ROW_WIDTH = { full: 1100, pane: Number.POSITIVE_INFINITY } as const;
/** The full view has the player's transport drawn over its bottom; Android's 24 dp sits above it. */
const RESYNC_BOTTOM = { full: 272, pane: 24 } as const;

function hexToRgb(hex: string): Rgb {
  const value = hex.replace("#", "");
  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16),
  };
}

const isAlign = (value: string): value is LyricsAlign => value === "left" || value === "center" || value === "right";

export interface MusicLyricsProps {
  track: SongItem | null;
  /** The full-bleed lyrics view, or a side pane next to the song. */
  variant: "full" | "pane";
  /** The player's accent. It is used once there is a `backdrop` to check its contrast against. */
  accent: Rgb | null;
  /** The colour the lyrics are drawn over. Without one the lyrics use the theme's text colour. */
  backdrop: Rgb | null;
  /** False while the host keeps the lyrics mounted but out of sight: their loops stop. */
  active: boolean;
  className?: string;
}

/** The lyrics of the song playing, with their sync offset controls; the host places the actions menu. */
export function MusicLyrics({ track, variant, accent, backdrop, active, className = "" }: MusicLyricsProps) {
  const lyrics = useLyrics(track);
  const songDuration = useMusicPlayerStore((s) => s.duration);
  const syncedLyrics = useVideoFittedLyrics(
    track ? track.videoId ?? track.id : null,
    lyrics.isSynced ? lyrics.entries : NO_LINES,
    track?.duration || songDuration,
  );
  const isPlaying = useMusicPlayerStore((s) => s.isPlaying);
  const seek = useMusicPlayerStore((s) => s.seek);
  const syncOffsetMs = useLyricsStore((s) => s.syncOffsetMs);
  const showSyncControls = useLyricsStore((s) => s.showSyncControls);
  const { adjustSyncOffset, resetSyncOffset, setShowSyncControls, openSources } = useLyricsStore.getState();
  // A library file's own lyrics are all it gets, so there is nothing to search.
  const canSearch = useLyricsStore((s) => !!s.request && !isLocalMediaId(s.request.videoId));
  const [alignPref] = usePreference(SETTINGS.LYRICS_TEXT_ALIGN);
  const [showTranslation] = useBoolPref(SETTINGS.LYRICS_SHOW_TRANSLATION);
  const [showRomanization] = useBoolPref(SETTINGS.LYRICS_SHOW_ROMANIZATION);
  const [autoRomanize] = useBoolPref(SETTINGS.LYRICS_AUTO_ROMANIZE);
  const [romanizationOnly] = useBoolPref(SETTINGS.LYRICS_ROMANIZATION_ONLY);
  const [blurOtherLines] = useBoolPref(SETTINGS.LYRICS_BLUR_OTHER_LINES);
  const [animation] = useLyricsAnimation();
  const [glow] = useLyricsGlow();
  const [keepScreenOn] = useBoolPref(SETTINGS.LYRICS_KEEP_SCREEN_ON);
  useKeepScreenOn(keepScreenOn && active && isPlaying);
  const covered = useLyricsStore((s) => s.covered);
  const { theme, variant: themeVariant } = useTheme();
  const textColor = useMemo(() => hexToRgb(theme.variants[themeVariant].onSurface), [theme, themeVariant]);
  const lyricAccent = backdrop && accent ? accent : textColor;

  // Lines carry the offset-adjusted time; the song seeks to where that line really is.
  const onSeekTo = useCallback(
    (lineTimeMs: number) => seek(Math.max(0, lineTimeMs - useLyricsStore.getState().syncOffsetMs) / 1000),
    [seek],
  );

  return (
    <div className={`relative ${className}`}>
      <LyricsPanel
        lyrics={lyrics.plain}
        syncedLyrics={syncedLyrics}
        isLoading={lyrics.loading}
        providerName={lyrics.providerName}
        accent={lyricAccent}
        backdrop={backdrop}
        baseTextSize={TEXT_SIZE[variant]}
        maxRowWidth={MAX_ROW_WIDTH[variant]}
        textAlign={isAlign(alignPref) ? alignPref : "center"}
        showTranslation={showTranslation}
        showRomanization={showRomanization}
        autoRomanize={autoRomanize}
        romanizationOnly={romanizationOnly}
        blurOtherLines={blurOtherLines}
        animation={animation}
        glow={glow}
        syncOffsetMs={syncOffsetMs}
        active={active && !covered}
        isPlaying={isPlaying}
        onSeekTo={onSeekTo}
        resyncBottom={RESYNC_BOTTOM[variant]}
        onSearch={canSearch ? openSources : undefined}
        className="h-full w-full"
      />
      {lyrics.source && !lyrics.isSynced && (
        <p className="pointer-events-none absolute inset-x-0 top-[58px] z-10 text-center text-xs font-medium text-chrome-neutral-400">
          {lyrics.source}
        </p>
      )}
      {showSyncControls && (
        <div className={`absolute inset-x-0 z-20 mx-auto w-full max-w-md px-5 ${variant === "full" ? "top-24" : "top-2"}`}>
          <LyricsSyncOffsetRow
            offsetMs={syncOffsetMs}
            onAdjust={adjustSyncOffset}
            onReset={resetSyncOffset}
            onHide={() => setShowSyncControls(false)}
          />
        </div>
      )}
    </div>
  );
}
