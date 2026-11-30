import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Headphones, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { usePlayerStore } from "../../store/usePlayerStore";
import { useMusicPlayerStore } from "../../store/useMusicPlayerStore";
import { getString } from "../../lib/i18n/index";
import type { SongItem } from "../../types/music";

/*
  The floating mini player's controls as Flow for Android lays them out (MiniPlayerControls.kt):
  play and pause in the top-start corner, close in the top-end corner, and previous and next along
  the bottom. Nothing else: no progress bar, no skip-ten-seconds, no drag handle and no expand
  button, because tapping the video itself brings the player back.

  Between previous and next sits "background play": it hands the video's audio to the music player,
  at the same second, and closes the video. The music player keeps playing with the app in the
  background, which a video element does not.
*/

/** A drag that moves this far is a drag, not a tap. */
const TAP_SLOP_PX = 8;

const BUTTON = "pointer-events-auto grid place-items-center rounded-full bg-black/55 text-white transition-transform active:scale-90";

function MiniButton({
  label,
  onClick,
  size,
  children,
  className = "",
}: {
  label: string;
  onClick: () => void;
  size: "top" | "bottom";
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-drag-ignore="true"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={`${BUTTON} ${size === "top" ? "h-10 w-10" : "h-9 w-9"} ${className}`}
    >
      {children}
    </button>
  );
}

/** What the music player needs to play a video's audio. */
export function songFromVideo(video: {
  id: string;
  title: string;
  channelName: string;
  channelId?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
}): SongItem {
  return {
    id: video.id,
    title: video.title,
    artists: [{ name: video.channelName, id: video.channelId ?? null }],
    album: null,
    duration: video.durationSeconds ?? null,
    musicVideoType: null,
    thumbnail: video.thumbnailUrl ?? "",
    explicit: false,
    videoId: video.id,
    playlistId: null,
    params: null,
  };
}

export function AdaptiveMiniControls({
  containerRef,
  isPlaying,
  isLive = false,
  togglePlay,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  isPlaying: boolean;
  isLive?: boolean;
  togglePlay: () => void;
}) {
  const playNext = usePlayerStore((s) => s.playNext);
  const playPrevious = usePlayerStore((s) => s.playPrevious);
  const dismissVideoPlayer = usePlayerStore((s) => s.dismissVideoPlayer);
  const pressRef = useRef<{ x: number; y: number } | null>(null);

  const playInBackground = () => {
    const { currentVideo, currentTime } = usePlayerStore.getState();
    if (!currentVideo) return;
    const element = containerRef.current?.querySelector("video");
    const at = element && Number.isFinite(element.currentTime) ? element.currentTime : currentTime;
    // The music player takes over from this second; closing the video stops it playing twice.
    void useMusicPlayerStore.getState().playQueue([songFromVideo(currentVideo)], 0, null, { at: at || 0, autoplay: true });
    dismissVideoPlayer();
  };

  const expand = () => {
    usePlayerStore.getState().expandVideoPlayer();
    window.dispatchEvent(new CustomEvent("flow-video-expand-request"));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    pressRef.current = { x: event.clientX, y: event.clientY };
  };
  const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const press = pressRef.current;
    pressRef.current = null;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP_PX) return;
    expand();
  };

  return (
    <div
      data-mini-controls
      className="pointer-events-auto absolute inset-0 z-20 cursor-pointer"
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      <MiniButton
        size="top"
        label={getString(isPlaying ? "pause" : "play")}
        onClick={togglePlay}
        className="absolute left-1 top-1"
      >
        {isPlaying ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" className="ml-0.5" />}
      </MiniButton>
      <MiniButton size="top" label={getString("player_close_video")} onClick={dismissVideoPlayer} className="absolute right-1 top-1">
        <X size={22} />
      </MiniButton>
      <div className="pointer-events-none absolute inset-x-0 bottom-1 flex items-center justify-around px-6">
        <MiniButton size="bottom" label={getString("previous")} onClick={playPrevious}>
          <SkipBack size={18} fill="currentColor" />
        </MiniButton>
        {!isLive && (
          <MiniButton size="bottom" label={getString("download_mode_audio")} onClick={playInBackground}>
            <Headphones size={18} />
          </MiniButton>
        )}
        <MiniButton size="bottom" label={getString("next")} onClick={() => playNext()}>
          <SkipForward size={18} fill="currentColor" />
        </MiniButton>
      </div>
    </div>
  );
}
