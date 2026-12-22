import { ThumbsDown, ThumbsUp } from "lucide-react";

import { getString } from "../../lib/i18n/index";
import { SETTINGS } from "../../lib/settings/schema";
import { useBoolPref } from "../../lib/usePreference";
import { isMusicVideo } from "../../lib/utils";
import type { VideoSummary } from "../../types/video";
import { useFeedbackToasts } from "./useFeedbackToasts";

const BUTTON = "grid h-9 w-9 place-items-center rounded-full text-chrome-neutral-400 active:bg-chrome-neutral-800";

/** The two feed lessons from a card's menu, one tap away: more like this, and not interested. */
export function CardFeedback({ video }: { video: VideoSummary }) {
  const [shown] = useBoolPref(SETTINGS.CARD_FEEDBACK_BUTTONS);
  const feedback = useFeedbackToasts();
  // The video engine never learns from music, so the buttons would do nothing there.
  if (!shown || isMusicVideo(video)) return null;
  return (
    <div className="-me-2 flex shrink-0 items-start">
      <button type="button" aria-label={getString("menu_more_like_this")} className={BUTTON} onClick={() => void feedback.moreLikeThis(video)}>
        <ThumbsUp size={17} />
      </button>
      <button type="button" aria-label={getString("menu_not_interested")} className={BUTTON} onClick={() => void feedback.notInterested(video)}>
        <ThumbsDown size={17} />
      </button>
    </div>
  );
}
