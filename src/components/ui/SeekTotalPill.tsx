import { ChevronsLeft, ChevronsRight } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import type { SeekFeedback } from "../../lib/seekFeedback";

type SeekTotalPillProps = {
  feedback: SeekFeedback;
  /** Placement only; the pill draws its own look. */
  className?: string;
};

/** A skip's running total in the volume pill's look, with no tint and no motion. */
export function SeekTotalPill({ feedback, className = "" }: SeekTotalPillProps) {
  if (!feedback.visible) return null;
  const forward = feedback.direction === "forward";
  const Chevrons = forward ? ChevronsRight : ChevronsLeft;
  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none flex items-center gap-2 rounded-full bg-chrome-black/60 px-5 py-2 text-chrome-white ${className}`}
    >
      <Chevrons size={18} aria-hidden="true" />
      <span className="text-sm font-bold tabular-nums">
        {getString(forward ? "player_seek_seconds_forward" : "player_seek_seconds_back", feedback.seconds)}
      </span>
    </div>
  );
}
