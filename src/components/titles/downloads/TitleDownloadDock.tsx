import { motion } from "framer-motion";
import { Clapperboard, Pause, Play, RotateCcw, X } from "lucide-react";

import type { TitleDownloadProgress } from "../../../lib/api/titleDownloads";
import { joinIsolated } from "../../../lib/direction";
import { formatBytes, formatSpeed, formatTimeLeft } from "../../../lib/downloadOptions";
import { getString } from "../../../lib/i18n/index";
import { jobFraction, useTitleDownloadActions } from "../../../lib/titles/useTitleDownloadState";
import { useProxiedImageUrl } from "../../../lib/useProxiedImageUrl";
import { useTitleDownloadsStore } from "../../../store/useTitleDownloadsStore";

const ERROR_TEXT = {
  noStream: "titles_download_error_no_stream",
  blocked: "titles_download_error_blocked",
  network: "titles_download_error_network",
  unsupported: "titles_download_error_unsupported",
  space: "titles_download_error_space",
  disk: "titles_download_error_disk",
} as const;

function stageText(job: TitleDownloadProgress): string {
  switch (job.status) {
    case "queued":
      return getString("titles_download_waiting");
    case "searching":
      return getString("titles_sources_searching");
    case "finishing":
      return getString("titles_download_finishing");
    case "paused":
      return job.error === "space" ? getString(ERROR_TEXT.space) : getString("download_paused");
    case "failed":
      return getString(job.error ? ERROR_TEXT[job.error] : "titles_download_error_network");
    default: {
      const fraction = jobFraction(job);
      const left = job.bytesPerSec && job.totalBytes ? (job.totalBytes - job.bytes) / job.bytesPerSec : null;
      return joinIsolated(
        [
          job.totalBytes ? `${formatBytes(job.bytes) ?? "0 MB"} / ${formatBytes(job.totalBytes)}` : formatBytes(job.bytes),
          formatSpeed(job.bytesPerSec),
          left !== null ? getString("titles_download_left", formatTimeLeft(left) ?? "") : fraction !== null ? `${Math.round(fraction * 100)}%` : null,
        ],
        " · ",
      );
    }
  }
}

function Artwork({ src }: { src: string | null }) {
  const proxied = useProxiedImageUrl(src);
  return (
    <div className="grid aspect-[2/3] w-9 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-container-highest text-chrome-neutral-500">
      {proxied ? <img src={proxied} alt="" className="h-full w-full object-cover" /> : <Clapperboard size={16} />}
    </div>
  );
}

function DockIcon({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid h-8 w-8 place-items-center rounded-full text-chrome-neutral-400 transition-colors duration-200 ease-out hover:bg-surface-container-highest hover:text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {children}
    </button>
  );
}

function TitleDockCard({ job }: { job: TitleDownloadProgress }) {
  const actions = useTitleDownloadActions();
  const fraction = jobFraction(job);
  const stopped = job.status === "paused" || job.status === "failed";
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -48 }}
      className="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 overflow-hidden rounded-2xl bg-surface-container-high p-2.5"
    >
      <Artwork src={job.poster} />
      <div className="min-w-0">
        <div dir="auto" className="truncate text-sm font-medium text-chrome-neutral-100">
          {job.title}
          {job.episodeName ? <span className="text-chrome-neutral-400"> · <bdi>{job.episodeName}</bdi></span> : null}
        </div>
        <div className={`mt-0.5 truncate text-xs tabular-nums ${job.status === "failed" ? "text-chrome-red-300" : "text-chrome-neutral-400"}`}>{stageText(job)}</div>
      </div>
      <div className="flex items-center gap-0.5 self-start">
        {job.status === "failed" ? (
          <DockIcon label={getString("titles_download_retry")} onClick={() => actions.resume(job.id)}>
            <RotateCcw size={15} />
          </DockIcon>
        ) : job.status !== "finishing" ? (
          <DockIcon label={getString(stopped ? "titles_download_resume" : "titles_download_pause")} onClick={() => (stopped ? actions.resume(job.id) : actions.pause(job.id))}>
            {stopped ? <Play size={15} /> : <Pause size={15} />}
          </DockIcon>
        ) : null}
        <DockIcon label={getString("titles_download_cancel")} onClick={() => actions.cancel(job.id)}>
          <X size={15} />
        </DockIcon>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-[3px] bg-surface-container-highest">
        <div
          className={`h-full transition-[width] duration-500 ${job.status === "downloading" ? "bg-primary" : "bg-chrome-neutral-500"}`}
          style={{ width: `${Math.round((fraction ?? 0) * 100)}%` }}
        />
      </div>
    </motion.div>
  );
}

/** Movies & TV downloads in the download dock, under YouTube's. */
export function TitleDownloadDock() {
  const jobs = useTitleDownloadsStore((s) => s.jobs);
  const list = Object.values(jobs);
  return (
    <>
      {list.map((job) => (
        <TitleDockCard key={job.id} job={job} />
      ))}
    </>
  );
}
