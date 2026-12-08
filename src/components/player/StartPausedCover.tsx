import { Play } from "lucide-react";

import { getString } from "../../lib/i18n/index";

interface StartPausedCoverProps {
  poster?: string | null;
  compact: boolean;
  onPlay: () => void;
}

/**
 * Over a video opened with Start videos paused: its thumbnail and a Play button until play is
 * pressed. Presses around the button fall through to the video, which plays on a click too.
 */
export function StartPausedCover({ poster, compact, onPlay }: StartPausedCoverProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-[16] grid place-items-center bg-chrome-black">
      {poster && <img src={poster} alt="" className="absolute inset-0 h-full w-full object-contain" />}
      <button
        type="button"
        aria-label={getString("play")}
        onClick={onPlay}
        className={`pointer-events-auto relative grid place-items-center rounded-full bg-chrome-black/60 text-chrome-white transition-colors duration-200 ease-out hover:bg-chrome-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-95 ${
          compact ? "h-16 w-16" : "h-24 w-24"
        }`}
      >
        <Play size={compact ? 30 : 48} fill="currentColor" className="ms-1" />
      </button>
    </div>
  );
}
