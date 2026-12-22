import { useEffect, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  Heart,
  ListMusic,
  Mic2,
  MoreHorizontal,
  Pause,
  Play,
  SlidersHorizontal,
} from "lucide-react";

import { useMusicPlayerStore } from "../../../store/useMusicPlayerStore";
import { useLikesStore } from "../../../store/useLikesStore";
import { useBoolPref } from "../../../lib/usePreference";
import { SETTINGS } from "../../../lib/settings/schema";
import { getString } from "../../../lib/i18n/index";
import { isLocalMediaId } from "../../../lib/localMediaId";
import { toggleSongLikeWithToast } from "../../../lib/songLikeToast";
import type { SongItem } from "../../../types/music";
import { HapticButton } from "../HapticButton";
import { ArtistLinks } from "../ArtistLinks";
import { MusicArtwork } from "../MusicArtwork";
import { MusicCardMenu, useMusicContextMenu } from "../MusicCardMenu";
import { MusicScrubber } from "../MusicScrubber";
import { MusicQueuePane } from "../MusicQueuePane";
import { LyricsActionsMenu } from "../MusicLyrics";
import { LyricsCoverBackground } from "../lyrics/LyricsCoverBackground";
import { EqPanel } from "../EqPanel";
import { PlayOnButton } from "../../playon/PlayOnButton";
import { MusicSleepTimerButton } from "../MusicSleepTimerButton";
import { PlayerErrorState } from "../../ui/PlayerErrorState";
import { AnimatedArtworkLoop } from "../player/AnimatedArtworkLoop";
import { HiddenArtworkPlate } from "../player/HiddenArtworkPlate";
import { PlayerTransport } from "../player/PlayerTransport";
import { useNowPlayingMenuActions } from "../useNowPlayingMenuActions";
import type { useMusicPlayerError } from "../../../lib/useMusicPlayerError";
import type { useLyricsBackground, useLyricsCover } from "../../../lib/lyrics/useLyricsCover";
import type { useFullPlayerColors } from "../../../lib/usePlayerColors";

const rgbCss = ({ r, g, b }: { r: number; g: number; b: number }) => `rgb(${r} ${g} ${b})`;

const TOP_BTN =
  "grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--player-tonal)] text-[var(--player-ink)] transition-colors duration-200 ease-out active:scale-95";

const META_BTN =
  "grid h-10 w-10 shrink-0 place-items-center rounded-full text-chrome-neutral-300 transition-colors duration-200 ease-out active:bg-surface-container-high active:text-chrome-neutral-100";

interface MobileFullLayerProps {
  currentTrack: SongItem;
  queueSource: string | null;
  isQueue: boolean;
  isLyrics: boolean;
  eqOpen: boolean;
  setEqOpen: (open: boolean) => void;
  eqEnabled: boolean;
  playerColors: ReturnType<typeof useFullPlayerColors>;
  paneSurface?: CSSProperties;
  lyricsBackground: ReturnType<typeof useLyricsBackground>;
  lyricsCover: ReturnType<typeof useLyricsCover>;
  lyricsOnCover: ReturnType<typeof useLyricsCover> | null;
  lyricsView: (variant: "full" | "pane", className: string) => ReactNode;
  musicError: ReturnType<typeof useMusicPlayerError>;
  onCloseOverlay: () => void;
  onToggleQueue: () => void;
  onToggleLyrics: () => void;
  onBackToPlayer: () => void;
}

/**
 * Mobile-first full Music Player layout for iOS phones and compact iPad windows.
 * Keeps every control uncluttered and readable:
 * - Spacious top bar (collapse, clean source label, single right action)
 * - Unsquished Now Playing column with generous artwork, full title/artist, scrubber & transport
 * - Full-width Queue view with compact Now Playing header (no 50/50 split crushing)
 * - Full-bleed Lyrics view with properly sized transport controls
 * - Bottom action bar (Up Next, Lyrics, Equalizer, Sleep Timer) + slide-up Equalizer sheet
 */
export function MobileFullLayer({
  currentTrack,
  queueSource,
  isQueue,
  isLyrics,
  eqOpen,
  setEqOpen,
  eqEnabled,
  playerColors,
  paneSurface,
  lyricsBackground,
  lyricsCover,
  lyricsOnCover,
  lyricsView,
  musicError,
  onCloseOverlay,
  onToggleQueue,
  onToggleLyrics,
  onBackToPlayer,
}: MobileFullLayerProps) {
  const isPlaying = useMusicPlayerStore((s) => s.isPlaying);
  const togglePlay = useMusicPlayerStore((s) => s.togglePlay);
  const loading = useMusicPlayerStore((s) => s.isBuffering || s.loadingStreamId !== null);
  const [hideArtwork] = useBoolPref(SETTINGS.MUSIC_HIDE_ARTWORK);

  const likedItems = useLikesStore((s) => s.items);
  const likesLoaded = useLikesStore((s) => s.loaded);
  const loadLikes = useLikesStore((s) => s.load);
  const menu = useMusicContextMenu(true);
  const menuActions = useNowPlayingMenuActions(currentTrack, {
    onNavigate: onCloseOverlay,
    onOpenEqualizer: () => setEqOpen(true),
  });

  const videoId = currentTrack.videoId ?? currentTrack.id;
  const liked = likedItems.some((item) => item.kind === "music" && item.id === videoId);
  const artworkHidden = playerColors.style === "immersive";

  useEffect(() => {
    if (!likesLoaded) void loadLikes();
  }, [likesLoaded, loadLikes]);

  const handleLike = () => toggleSongLikeWithToast(currentTrack, liked);

  const artistNames = currentTrack.artists.map((a) => a.name).filter(Boolean).join(", ");

  const bottomActionBar = (
    <div
      data-sheet-drag-ignore
      className="relative z-30 flex w-full shrink-0 items-center justify-around gap-2 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pt-2"
    >
      <button
        type="button"
        onClick={onToggleQueue}
        aria-label={getString("music_queue")}
        aria-pressed={isQueue}
        className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl py-2 transition-colors duration-200 ${
          isQueue
            ? "bg-[var(--color-primary)]/20 text-[var(--color-primary)]"
            : "text-[color-mix(in_srgb,var(--player-ink)_76%,transparent)] active:bg-[var(--player-tonal)]"
        }`}
      >
        <ListMusic className="h-5 w-5" />
        <span className="truncate text-[11px] font-medium leading-tight">{getString("music_queue")}</span>
      </button>

      <button
        type="button"
        onClick={onToggleLyrics}
        aria-label={getString("music_lyrics")}
        aria-pressed={isLyrics}
        className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl py-2 transition-colors duration-200 ${
          isLyrics
            ? "bg-[var(--color-primary)]/20 text-[var(--color-primary)]"
            : "text-[color-mix(in_srgb,var(--player-ink)_76%,transparent)] active:bg-[var(--player-tonal)]"
        }`}
      >
        <Mic2 className="h-5 w-5" />
        <span className="truncate text-[11px] font-medium leading-tight">{getString("music_lyrics")}</span>
      </button>

      <button
        type="button"
        onClick={() => setEqOpen(!eqOpen)}
        aria-label={getString("music_equalizer")}
        aria-pressed={eqOpen || eqEnabled}
        className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl py-2 transition-colors duration-200 ${
          eqOpen || eqEnabled
            ? "bg-[var(--color-primary)]/20 text-[var(--color-primary)]"
            : "text-[color-mix(in_srgb,var(--player-ink)_76%,transparent)] active:bg-[var(--player-tonal)]"
        }`}
      >
        <SlidersHorizontal className="h-5 w-5" />
        <span className="truncate text-[11px] font-medium leading-tight">{getString("music_equalizer")}</span>
      </button>
    </div>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* FULL-BLEED LYRICS BACKGROUND */}
      {isLyrics && lyricsBackground !== "player" && (
        <LyricsCoverBackground cover={lyricsCover} moving={lyricsBackground === "moving"} />
      )}

      {/* TOP BAR */}
      <div
        className={`relative z-40 flex w-full shrink-0 items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top,0px))] ${
          isLyrics
            ? "bg-linear-to-b from-[color-mix(in_srgb,var(--player-ground)_75%,transparent)] to-transparent"
            : ""
        }`}
      >
        <HapticButton
          onClick={isQueue || isLyrics ? onBackToPlayer : onCloseOverlay}
          aria-label={getString("music_collapse")}
          className={TOP_BTN}
        >
          <ChevronDown className="h-5 w-5" />
        </HapticButton>

        <div className="flex min-w-0 flex-1 flex-col items-center justify-center text-center">
          {queueSource ? (
            <>
              <span className="text-[10px] font-semibold uppercase tracking-widest text-[color-mix(in_srgb,var(--player-ink)_55%,transparent)]">
                {getString("playing_from")}
              </span>
              <span className="max-w-full truncate text-xs font-medium text-[var(--player-ink)]">
                {queueSource}
              </span>
            </>
          ) : (
            <span className="max-w-full truncate text-xs font-medium text-[color-mix(in_srgb,var(--player-ink)_72%,transparent)]">
              {isQueue ? getString("music_queue") : isLyrics ? getString("music_lyrics") : ""}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isLyrics ? (
            <LyricsActionsMenu track={currentTrack} className={TOP_BTN} />
          ) : (
            <>
              <MusicSleepTimerButton />
              <PlayOnButton className={TOP_BTN} iconSize={18} />
            </>
          )}
        </div>
      </div>

      {/* ERROR BANNER */}
      {musicError.errorInfo && (
        <div className="relative z-30 mx-4 mb-2 shrink-0" data-sheet-drag-ignore>
          <PlayerErrorState
            variant="compact"
            error={musicError.errorInfo}
            onRetry={musicError.onRetry}
            onCopyLogs={musicError.onCopyLogs}
            onOpenInBrowser={musicError.onOpenInBrowser}
          />
        </div>
      )}

      {/* MAIN CONTENT AREA */}
      {isLyrics ? (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            {lyricsView("full", "absolute inset-0 z-10")}
          </div>
          <div
            data-sheet-drag-ignore
            style={
              lyricsOnCover
                ? ({ "--player-ground": rgbCss(lyricsOnCover.backdrop) } as CSSProperties)
                : undefined
            }
            className="relative z-20 flex shrink-0 flex-col items-center gap-3 bg-linear-to-t from-[color-mix(in_srgb,var(--player-ground)_92%,transparent)] via-[color-mix(in_srgb,var(--player-ground)_60%,transparent)] to-transparent px-5 pb-2 pt-8"
          >
            <div className="w-full">
              <MusicScrubber size="lg" showTimes countdown expressive />
            </div>
            <div className="flex w-full max-w-[280px] justify-center">
              <PlayerTransport size="md" withModes={false} />
            </div>
          </div>
        </div>
      ) : isQueue ? (
        <div className="relative z-10 flex min-h-0 flex-1 flex-col px-3 pt-1">
          {/* Compact Now Playing strip above the full-width Queue */}
          <div
            data-sheet-drag-ignore
            className="mb-3 flex shrink-0 items-center gap-3 rounded-2xl bg-[var(--player-tonal)]/80 px-3 py-2.5 backdrop-blur-md"
          >
            <button
              type="button"
              onClick={onBackToPlayer}
              className="flex min-w-0 flex-1 items-center gap-3 text-start"
            >
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl">
                <MusicArtwork
                  src={currentTrack.thumbnail}
                  alt={currentTrack.title}
                  loading={loading}
                  iconClassName="h-5 w-5"
                  className="h-full w-full rounded-xl"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p dir="auto" className="truncate text-sm font-semibold text-chrome-neutral-100">
                  {currentTrack.title}
                </p>
                {artistNames && (
                  <p dir="auto" className="truncate text-xs text-chrome-neutral-300">
                    {artistNames}
                  </p>
                )}
              </div>
            </button>
            <HapticButton
              onClick={togglePlay}
              aria-label={getString(isPlaying ? "music_pause" : "music_play")}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--color-primary)] text-[var(--color-on-primary)]"
            >
              {isPlaying ? <Pause className="h-5 w-5" fill="currentColor" /> : <Play className="h-5 w-5 translate-x-px" fill="currentColor" />}
            </HapticButton>
          </div>

          {/* Full-width Queue List */}
          <div
            data-sheet-drag-ignore
            style={paneSurface}
            className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl surface-panel p-3.5"
          >
            <MusicQueuePane />
          </div>
        </div>
      ) : (
        /* NOW PLAYING VIEW */
        <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-evenly px-6 py-2">
          {/* Square Artwork */}
          <div
            className={`relative aspect-square w-full max-w-[min(calc(100vw-3rem),40dvh)] shrink-0 overflow-hidden rounded-2xl shadow-2xl ${
              artworkHidden ? "invisible" : ""
            }`}
          >
            {hideArtwork ? (
              <HiddenArtworkPlate track={currentTrack} />
            ) : (
              <>
                <MusicArtwork
                  src={currentTrack.thumbnail}
                  alt={currentTrack.title}
                  loading={loading}
                  iconClassName="h-16 w-16"
                  className="h-full w-full rounded-2xl"
                />
                {!artworkHidden && <AnimatedArtworkLoop track={currentTrack} />}
              </>
            )}
          </div>

          {/* Track Metadata + Scrubber + Transport */}
          <div className="flex w-full max-w-md flex-col gap-4">
            <div
              ref={menu.cardRef}
              onContextMenu={menu.openMenuFromContext}
              className="flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <h1
                  dir="auto"
                  title={currentTrack.title}
                  className="line-clamp-2 select-text text-[22px] font-bold leading-snug tracking-tight text-chrome-neutral-100"
                >
                  {currentTrack.title}
                </h1>
                <ArtistLinks
                  artists={currentTrack.artists}
                  onNavigate={onCloseOverlay}
                  className="mt-1 line-clamp-1 max-w-full text-start text-[15px] text-chrome-neutral-300"
                />
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {!isLocalMediaId(videoId) && (
                  <HapticButton
                    onClick={() => void handleLike()}
                    aria-label={getString("music_like")}
                    aria-pressed={liked}
                    className={liked ? `${META_BTN} text-[var(--color-primary)]` : META_BTN}
                  >
                    <Heart className="h-5 w-5" fill={liked ? "currentColor" : "none"} />
                  </HapticButton>
                )}
                <HapticButton
                  onClick={menu.openMenuFromDots}
                  aria-label={getString("music_more_actions")}
                  className={META_BTN}
                >
                  <MoreHorizontal className="h-5 w-5" />
                </HapticButton>
              </div>
              <MusicCardMenu actions={menuActions} anchor={menu.anchor} onClose={menu.closeMenu} show={menu.showMenu} />
            </div>

            <MusicScrubber size="lg" showTimes countdown expressive />
            <PlayerTransport size="md" />
          </div>
        </div>
      )}

      {/* BOTTOM ACTION BAR */}
      {bottomActionBar}

      {/* SLIDE-UP EQUALIZER BOTTOM SHEET */}
      <AnimatePresence>
        {eqOpen && (
          <motion.div
            key="mobile-eq-backdrop"
            data-sheet-drag-ignore
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[150] flex items-end justify-center bg-chrome-black/60 backdrop-blur-xs"
            onClick={() => setEqOpen(false)}
          >
            <motion.div
              key="mobile-eq-sheet"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36, mass: 0.9 }}
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[84dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border-t border-outline-soft bg-surface-container pb-[max(1rem,env(safe-area-inset-bottom,0px))] shadow-2xl"
            >
              <div className="flex shrink-0 justify-center pb-1 pt-2.5">
                <div className="h-1 w-10 rounded-full bg-chrome-white/25" />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-2">
                <EqPanel open={true} onClose={() => setEqOpen(false)} placement="top" />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
