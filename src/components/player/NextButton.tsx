import { useState } from "react";
import { SkipForward } from "lucide-react";

import { interfaceDir } from "../../lib/direction";
import { getString } from "../../lib/i18n/index";
import { useNextOnSkip } from "../../lib/useNextOnSkip";
import { usePlayerStore } from "../../store/usePlayerStore";
import { UpNextSummary } from "./UpNextSummary";

/** The player bar's Next button. Hovering it shows what it would open. */
export function NextButton({ className }: { className: string }) {
  const next = useNextOnSkip();
  // Mounted on the first hover or focus, so a video nobody hovers Next on looks nothing up.
  const [wanted, setWanted] = useState(false);
  // A stub from YouTube's pick alone has no title until it opens, so there is nothing to show yet.
  const preview = next?.title ? next : null;
  const skip = () => usePlayerStore.getState().playNext(true);

  return (
    <span className="group/next relative flex" onPointerEnter={() => setWanted(true)} onFocus={() => setWanted(true)}>
      <button
        type="button"
        title={preview ? undefined : getString("next")}
        aria-label={getString("next")}
        onClick={skip}
        className={className}
      >
        <SkipForward size={19} fill="currentColor" />
      </button>
      {preview && wanted && (
        // Padding rather than margin bridges the gap, so the pointer can travel up to the card without it closing.
        <span className="invisible absolute bottom-full start-0 z-50 pb-2 opacity-0 transition-opacity duration-150 group-focus-within/next:visible group-focus-within/next:opacity-100 group-hover/next:visible group-hover/next:opacity-100">
          <button
            type="button"
            tabIndex={-1}
            dir={interfaceDir()}
            onClick={skip}
            className="flex w-72 rounded-xl border border-chrome-toast-border bg-chrome-toast/95 p-2 text-chrome-neutral-100 shadow-2xl hover:bg-chrome-toast"
          >
            <UpNextSummary video={preview} label={getString("player_up_next")} />
          </button>
        </span>
      )}
    </span>
  );
}
