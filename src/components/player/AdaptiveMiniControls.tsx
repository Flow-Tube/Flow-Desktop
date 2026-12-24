import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Headphones, Pause, Play, X } from "lucide-react";
import { useAudioOnlyVideoStore } from "../../store/useAudioOnlyVideoStore";
import { usePlayerStore } from "../../store/usePlayerStore";
import { getString } from "../../lib/i18n/index";
import { isYoutubeVideoId } from "../../lib/thumbnails";

/*
  The floating mini player's controls as Flow for Android shows them by default
  (MiniPlayerControls.kt): play and pause in the top-start corner and close in the top-end corner,
  plus one of the port's own that goes on with only the sound.
  Android's skip and previous/next buttons are options that are off by default, so they are not
  here, and neither are a progress bar, a drag handle or an expand button: tapping the video itself
  brings the player back.
*/

/** A drag that moves this far is a drag, not a tap. */
const TAP_SLOP_PX = 8;

const BUTTON =
  "pointer-events-auto absolute top-1.5 grid h-10 w-10 place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/15 backdrop-blur-md transition-transform active:scale-90";

function MiniButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className: string;
  children: ReactNode;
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
      className={`${BUTTON} ${className}`}
    >
      {children}
    </button>
  );
}

export function AdaptiveMiniControls({
  isPlaying,
  togglePlay,
  isLive,
}: {
  isPlaying: boolean;
  togglePlay: () => void;
  /** Accepted so the player can pass what it has; the buttons do not depend on it. */
  containerRef?: React.RefObject<HTMLDivElement | null>;
  /** A live stream has no sound track of its own to go on with. */
  isLive?: boolean;
}) {
  const dismissVideoPlayer = usePlayerStore((s) => s.dismissVideoPlayer);
  const canListen = usePlayerStore((s) => s.currentVideo !== null && isYoutubeVideoId(s.currentVideo.id)) && !isLive;
  const pressRef = useRef<{ x: number; y: number } | null>(null);

  const listen = () => {
    void useAudioOnlyVideoStore
      .getState()
      .switchCurrentVideoToAudioOnly()
      .catch((error) => console.warn("Failed to go on with only the sound", error));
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
      className="pointer-events-auto absolute inset-0 z-40 cursor-pointer"
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      <MiniButton label={getString(isPlaying ? "pause" : "play")} onClick={togglePlay} className="start-1.5">
        {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="translate-x-px" />}
      </MiniButton>
      {canListen && (
        <MiniButton label={getString("ios_audio_only_listen")} onClick={listen} className="start-[3.25rem]">
          <Headphones size={19} />
        </MiniButton>
      )}
      <MiniButton label={getString("player_close_video")} onClick={dismissVideoPlayer} className="end-1.5">
        <X size={19} />
      </MiniButton>
    </div>
  );
}
