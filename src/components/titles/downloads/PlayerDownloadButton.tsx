import { AlertCircle, ArrowDownToLine, HardDriveDownload } from "lucide-react";

import { getString } from "../../../lib/i18n/index";
import { jobFraction, useTitleDownloadState } from "../../../lib/titles/useTitleDownloadState";
import { useUiStore } from "../../../store/useUiStore";
import { ProgressRing } from "./TitleDownloadButton";

/**
 * The player's Download button: saves the stream that is playing. While that title downloads, or
 * once it is saved, it shows so and says where it is instead of starting another.
 */
export function PlayerDownloadButton({ mediaId, onDownload }: { mediaId: string; onDownload: () => void }) {
  const { saved, job } = useTitleDownloadState(mediaId);
  const showToast = useUiStore((s) => s.showToast);
  const fraction = job ? jobFraction(job) : null;
  const label = job
    ? job.status === "failed"
      ? getString("titles_download_failed_short")
      : getString("titles_download_progress", Math.round((fraction ?? 0) * 100))
    : saved
      ? getString("titles_downloaded")
      : getString("titles_player_download");
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => {
        if (job) showToast({ message: getString("titles_download_in_downloads") });
        else if (saved) showToast({ message: getString("titles_download_already") });
        else onDownload();
      }}
      className="grid h-7 w-7 place-items-center rounded-full hover:bg-chrome-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {job ? (
        job.status === "failed" ? <AlertCircle size={19} className="text-chrome-red-400" /> : <ProgressRing fraction={fraction} size={19} />
      ) : saved ? (
        <HardDriveDownload size={19} className="text-primary/90" />
      ) : (
        <ArrowDownToLine size={19} />
      )}
    </button>
  );
}
