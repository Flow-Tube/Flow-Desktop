import { Gauge } from "lucide-react";

import type { SpeedFeedback } from "../../lib/useSpeedFeedback";

type SpeedFeedbackPillProps = {
  feedback: SpeedFeedback;
  /** Placement only; the pill draws its own look. */
  className?: string;
};

/** The speed a key just set, shown for a moment over the video, in the volume pill's look. */
export function SpeedFeedbackPill({ feedback, className = "" }: SpeedFeedbackPillProps) {
  return (
    <div
      key={feedback.id}
      role="status"
      aria-live="polite"
      className={`pointer-events-none flex items-center gap-2 rounded-full bg-chrome-black/60 px-5 py-2 text-chrome-white animate-fade-in ${className}`}
    >
      <Gauge size={18} aria-hidden="true" />
      <span className="text-sm font-bold tabular-nums">{`${feedback.rate}x`}</span>
    </div>
  );
}
