import { useEffect, useRef, useState } from "react";
import {
  ALargeSmall,
  ChevronDown,
  Ellipsis,
  Heart,
  Languages,
  List,
  MessageSquareQuote,
  SlidersHorizontal,
  Speaker,
} from "lucide-react";

import { getString } from "../../../lib/i18n/index";
import { isLocalMediaId } from "../../../lib/localMediaId";
import type { useLyricsBackground, useLyricsCover } from "../../../lib/lyrics/useLyricsCover";
import { artistsText } from "../../../lib/musicFormat";
import { useModalDialogOpen } from "../../../lib/nativeGlass";
import { SETTINGS } from "../../../lib/settings/schema";
import { toggleSongLikeWithToast } from "../../../lib/songLikeToast";
import type { useMusicPlayerError } from "../../../lib/useMusicPlayerError";
import type { useFullPlayerColors } from "../../../lib/usePlayerColors";
import { useBoolPref } from "../../../lib/usePreference";
import { useLikesStore } from "../../../store/useLikesStore";
import { useMusicPlayerStore } from "../../../store/useMusicPlayerStore";
import type { SongItem } from "../../../types/music";
import { useControlledDevice, type ControlledDevice } from "../../../lib/live/usePlayOn";
import { youtubeThumbnailUrl } from "../../../lib/thumbnails";
import { MobilePlayerError } from "../../ui/MobilePlayerError";
import { PlayerErrorState } from "../../ui/PlayerErrorState";
import { ArtistLinks } from "../ArtistLinks";
import { MusicArtwork } from "../MusicArtwork";
import { MusicLyrics } from "../MusicLyrics";
import { LyricsCoverBackground } from "../lyrics/LyricsCoverBackground";
import { AnimatedArtworkLoop } from "../player/AnimatedArtworkLoop";
import { HiddenArtworkPlate } from "../player/HiddenArtworkPlate";
import { useNowPlayingMenuActions } from "../useNowPlayingMenuActions";
import { EqualizerSheet } from "./mobile/EqualizerSheet";
import { GlassIsland, GlassIslands } from "./mobile/GlassIslands";
import { LyricsOptions } from "./mobile/LyricsOptions";
import { MobileQueue } from "./mobile/MobileQueue";
import { PlaybackControls } from "./mobile/PlaybackControls";
import { songMenu, usePlayOnMenu, useSleepTimerMenu } from "./mobile/playerMenus";
import { MarqueeText } from "../../iosSettings/MarqueeText";

const WHITE = { r: 255, g: 255, b: 255 };

/** What the other device plays, as a song: the one from the queue here when it came along. */
function songOf({ now }: ControlledDevice, queue: SongItem[]): SongItem {
  const known = queue.find((song) => (song.videoId ?? song.id) === now.video);
  if (known) return known;
  return {
    id: now.video,
    videoId: now.video,
    title: now.title,
    artists: now.by ? [{ id: null, name: now.by }] : [],
    album: null,
    duration: now.dur / 1000,
    musicVideoType: null,
    thumbnail: youtubeThumbnailUrl(now.video),
    explicit: false,
    playlistId: null,
    params: null,
  };
}

const DIM = "text-[color-mix(in_srgb,var(--player-ink)_70%,transparent)]";

interface MobileFullLayerProps {
  currentTrack: SongItem;
  /** The cover's URL as the artwork loads it, for the backdrop. */
  coverSrc: string | null | undefined;
  queueSource: string | null;
  open: boolean;
  isQueue: boolean;
  isLyrics: boolean;
  eqOpen: boolean;
  setEqOpen: (open: boolean) => void;
  eqEnabled: boolean;
  playerColors: ReturnType<typeof useFullPlayerColors>;
  lyricsBackground: ReturnType<typeof useLyricsBackground>;
  lyricsCover: ReturnType<typeof useLyricsCover>;
  musicError: ReturnType<typeof useMusicPlayerError>;
  onCloseOverlay: () => void;
  onToggleQueue: () => void;
  onToggleLyrics: () => void;
  onBackToPlayer: () => void;
}

/**
 * The full music player on phones, laid out like the iPhone's own: the source centred between two
 * round buttons, the cover, the song, its controls, and a glass bar that switches to the lyrics,
 * the equalizer and the queue. The buttons, menus and sheets are drawn natively in Liquid Glass.
 */
export function MobileFullLayer({
  currentTrack,
  coverSrc,
  queueSource,
  open,
  isQueue,
  isLyrics,
  eqOpen,
  setEqOpen,
  eqEnabled,
  playerColors,
  lyricsBackground,
  lyricsCover,
  musicError,
  onCloseOverlay,
  onToggleQueue,
  onToggleLyrics,
  onBackToPlayer,
}: MobileFullLayerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const covered = useModalDialogOpen(true, rootRef);
  const [lyricsOptionsOpen, setLyricsOptionsOpen] = useState(false);
  const [showTranslation, setShowTranslation] = useBoolPref(SETTINGS.LYRICS_SHOW_TRANSLATION);
  const menu = songMenu(useNowPlayingMenuActions(currentTrack, { onNavigate: onCloseOverlay }), useSleepTimerMenu());
  const playOnMenu = usePlayOnMenu();
  const controlled = useControlledDevice();
  const queue = useMusicPlayerStore((s) => s.queue);
  const shownTrack = controlled ? songOf(controlled, queue) : currentTrack;
  // The controls here drive the other device then, so it is named, with what it plays.
  const heading = controlled
    ? {
        over: getString("play_on_playing_on", controlled.name || getString("play_on_another_device")),
        text: controlled.now.title,
      }
    : queueSource
      ? { over: getString("playing_from"), text: queueSource }
      : null;

  const dark = playerColors.rootStyle.colorScheme !== "light";
  const { roles } = playerColors.colors;
  const lyricsOnCover = lyricsBackground !== "player" ? lyricsCover : null;

  useEffect(() => {
    if (!isLyrics || !open) setLyricsOptionsOpen(false);
    if (!open) setEqOpen(false);
  }, [isLyrics, open, setEqOpen]);

  const iconClass = "h-6 w-6 [stroke-width:2.3]";
  return (
    <GlassIslands active={open && !covered} dark={dark} hostRef={rootRef} layoutKey={Boolean(musicError.errorInfo && (isQueue || isLyrics))}>
      <div ref={rootRef} className="group/glass relative flex min-h-0 flex-1 flex-col">
        {/* The default background, in the cover's own colours rather than washed towards black. */}
        {playerColors.style === "blur_gradient" && dark && coverSrc && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {/* Blurred small and scaled up, which costs a fraction of a full-screen blur. An image, not a
                canvas: iOS stops handing out canvases once the lyrics have used up its limit. */}
            <img
              src={coverSrc}
              alt=""
              draggable={false}
              className="absolute inset-0 m-auto h-1/4 w-1/4 max-w-none scale-[5.5] object-cover blur-[14px] brightness-[.72] saturate-150"
            />
            <div className="absolute inset-0 bg-linear-to-b from-chrome-black/15 to-chrome-black/50" />
          </div>
        )}
        {isLyrics && lyricsBackground !== "player" && (
          <LyricsCoverBackground cover={lyricsCover} moving={lyricsBackground === "moving"} />
        )}

        <header className="relative z-10 grid shrink-0 grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-3 px-5 pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
          <GlassIsland
            id="collapse"
            className="h-11 w-11"
            items={[
              {
                id: "collapse",
                label: getString("music_collapse"),
                symbol: "chevron.down",
                size: 17,
                icon: <ChevronDown className={iconClass} />,
                onPress: isQueue || isLyrics ? onBackToPlayer : onCloseOverlay,
              },
            ]}
          />
          <div className="min-w-0 text-center">
            {heading && (
              <>
                <p className={`truncate text-xs ${DIM}`}>{heading.over}</p>
                <p dir="auto" className="truncate text-sm font-semibold text-[var(--player-ink)]">
                  {heading.text}
                </p>
              </>
            )}
          </div>
          <GlassIsland
            id="more"
            className="h-11 w-11"
            items={[
              {
                id: "more",
                label: getString("music_more_actions"),
                symbol: "ellipsis",
                size: 17,
                menu,
                icon: <Ellipsis className={iconClass} />,
              },
            ]}
          />
        </header>

        <main className="relative flex min-h-0 flex-1 flex-col px-6">
          {isQueue || isLyrics ? (
            <>
              <SongStrip track={shownTrack} onOpen={onBackToPlayer} />
              {/* In flow above the queue and lyrics so native glass controls below shift down instead of overlapping it. */}
              {musicError.errorInfo && (
                <div className="relative z-20 flex shrink-0 justify-center pt-3" data-sheet-drag-ignore>
                  <PlayerErrorState
                    variant="compact"
                    error={musicError.errorInfo}
                    onRetry={musicError.onRetry}
                    onCopyLogs={musicError.onCopyLogs}
                    onOpenInBrowser={musicError.onOpenInBrowser}
                  />
                </div>
              )}
              {isQueue ? (
                <MobileQueue />
              ) : (
                <div className="relative min-h-0 flex-1" data-sheet-drag-ignore>
                  <MusicLyrics
                    track={currentTrack}
                    variant="pane"
                    accent={dark ? WHITE : roles.primary}
                    backdrop={lyricsOnCover ? lyricsOnCover.backdrop : roles.surface}
                    active
                    className="-mx-6 h-full"
                  />
                  <GlassIsland
                    id="lyrics-tools"
                    vertical
                    className="absolute bottom-3 end-0 z-20 h-[98px] w-12"
                    items={[
                      {
                        id: "translate",
                        label: getString("lyrics_show_translation"),
                        symbol: "translate",
                        size: 17,
                        selected: showTranslation,
                        icon: <Languages className="h-5 w-5" />,
                        onPress: () => setShowTranslation(!showTranslation),
                      },
                      {
                        id: "lyrics-options",
                        label: getString("lyrics_actions"),
                        symbol: "textformat.size",
                        size: 17,
                        icon: <ALargeSmall className="h-6 w-6" />,
                        onPress: () => setLyricsOptionsOpen(true),
                      },
                    ]}
                  />
                </div>
              )}
            </>
          ) : (
            <NowPlaying
              track={shownTrack}
              artworkHidden={playerColors.style === "immersive"}
              onNavigate={onCloseOverlay}
              musicError={musicError}
            />
          )}
        </main>

        <footer className="relative z-10 shrink-0 px-6 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
          <PlaybackControls compact={isQueue || isLyrics} />
          <GlassIsland
            id="views"
            className="mt-2 h-[58px] w-full"
            items={[
              {
                id: "lyrics",
                label: getString("music_lyrics"),
                symbol: "quote.bubble",
                selected: isLyrics,
                icon: <MessageSquareQuote className={iconClass} />,
                onPress: onToggleLyrics,
              },
              ...(playOnMenu
                ? [
                    {
                      id: "play-on",
                      label: getString("play_on_title"),
                      symbol: "hifispeaker.2",
                      menu: playOnMenu,
                      icon: <Speaker className={iconClass} />,
                    },
                  ]
                : []),
              {
                id: "equalizer",
                label: `${getString("music_equalizer")}: ${getString(eqEnabled ? "eq_state_on" : "eq_state_off")}`,
                symbol: "slider.horizontal.3",
                icon: <SlidersHorizontal className={iconClass} />,
                onPress: () => setEqOpen(true),
              },
              {
                id: "queue",
                label: getString("music_queue"),
                symbol: "list.bullet",
                selected: isQueue,
                icon: <List className={iconClass} />,
                onPress: onToggleQueue,
              },
            ]}
          />
        </footer>

        <LyricsOptions track={currentTrack} open={lyricsOptionsOpen} dark={dark} onClose={() => setLyricsOptionsOpen(false)} />
        {eqOpen && <EqualizerSheet dark={dark} onClose={() => setEqOpen(false)} />}
      </div>
    </GlassIslands>
  );
}

/** The heart beside the song; a file on this device has nothing to like on YouTube Music. */
function LikeButton({ track }: { track: SongItem }) {
  const items = useLikesStore((s) => s.items);
  const loaded = useLikesStore((s) => s.loaded);
  const load = useLikesStore((s) => s.load);
  const videoId = track.videoId ?? track.id;
  const liked = items.some((item) => item.kind === "music" && item.id === videoId);

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  if (isLocalMediaId(videoId)) return null;
  return (
    <GlassIsland
      id="like"
      className="h-11 w-11"
      items={[
        {
          id: "like",
          label: getString("music_like"),
          symbol: liked ? "heart.fill" : "heart",
          size: 17,
          icon: <Heart className="h-5 w-5" fill={liked ? "currentColor" : "none"} />,
          onPress: () => void toggleSongLikeWithToast(track, liked),
        },
      ]}
    />
  );
}

/** The song in small above the lyrics and the queue; a tap leads back to the cover. */
function SongStrip({ track, onOpen }: { track: SongItem; onOpen: () => void }) {
  return (
    <div className="relative z-10 flex shrink-0 items-center gap-3 pt-4">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-start">
        <MusicArtwork src={track.thumbnail} alt="" className="h-[58px] w-[58px] shrink-0 rounded-[10px] shadow-lg" />
        <span className="min-w-0 flex-1">
          <MarqueeText className="text-[17px] font-semibold text-[var(--player-ink)]">
            {track.title}
          </MarqueeText>
          <MarqueeText className={`text-[15px] ${DIM}`}>
            {artistsText(track.artists)}
          </MarqueeText>
        </span>
      </button>
      <LikeButton track={track} />
    </div>
  );
}

/** The error in place of the cover, all of it: replaces the sharp artwork so no corner ring bleeds through. */
function CoverError({ track, musicError }: { track: SongItem; musicError: MobileFullLayerProps["musicError"] }) {
  if (!musicError.errorInfo) return null;
  return (
    <div className="visible absolute inset-0 z-10 overflow-hidden bg-chrome-black" data-sheet-drag-ignore>
      <div className="absolute -inset-8 opacity-45 blur-xl saturate-150">
        <MusicArtwork src={track.thumbnail} alt="" className="h-full w-full" />
      </div>
      <div className="relative h-full">
        <MobilePlayerError
          variant="cover"
          error={musicError.errorInfo}
          onRetry={musicError.onRetry}
          onCopyLogs={musicError.onCopyLogs}
          onOpenInBrowser={musicError.onOpenInBrowser}
        />
      </div>
    </div>
  );
}

function NowPlaying({
  track,
  artworkHidden,
  onNavigate,
  musicError,
}: {
  track: SongItem;
  artworkHidden: boolean;
  onNavigate: () => void;
  musicError: MobileFullLayerProps["musicError"];
}) {
  const loading = useMusicPlayerStore((s) => s.loadingStreamId !== null);
  const [hideArtwork] = useBoolPref(SETTINGS.MUSIC_HIDE_ARTWORK);
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-evenly">
      <div
        className={`relative aspect-square w-full max-w-[44dvh] shrink-0 overflow-hidden rounded-[14px] shadow-2xl shadow-chrome-black/50 ${
          musicError.errorInfo ? "bg-chrome-black" : ""
        } ${artworkHidden ? "invisible" : ""}`}
      >
        {musicError.errorInfo ? (
          <CoverError track={track} musicError={musicError} />
        ) : hideArtwork ? (
          <HiddenArtworkPlate track={track} />
        ) : (
          <>
            <MusicArtwork src={track.thumbnail} alt={track.title} loading={loading} iconClassName="h-16 w-16" className="h-full w-full" />
            {!artworkHidden && <AnimatedArtworkLoop track={track} />}
          </>
        )}
      </div>
      <div className="flex w-full items-center gap-3">
        <div className="min-w-0 flex-1">
          <MarqueeText as="h1" className="text-[22px] font-bold leading-tight tracking-tight text-[var(--player-ink)]">
            {track.title}
          </MarqueeText>
          <ArtistLinks artists={track.artists} onNavigate={onNavigate} className={`mt-0.5 block truncate text-lg ${DIM}`} />
        </div>
        <LikeButton track={track} />
      </div>
    </div>
  );
}
