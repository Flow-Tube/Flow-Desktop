import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Clapperboard, Pause, Play, RotateCcw, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import type { TitleDownloadProgress } from "../../../lib/api/titleDownloads";
import { joinIsolated } from "../../../lib/direction";
import { formatBytes, formatSpeed, formatTimeLeft } from "../../../lib/downloadOptions";
import { getString } from "../../../lib/i18n/index";
import { posterAtWidth } from "../../../lib/titles/tmdbImages";
import { jobFraction, useTitleDownloadActions } from "../../../lib/titles/useTitleDownloadState";
import { useProxiedImageUrl } from "../../../lib/useProxiedImageUrl";
import { useTitleDownloadsStore } from "../../../store/useTitleDownloadsStore";
import { ProgressRing } from "./TitleDownloadButton";

/** How long a new download shows its full card before it shrinks to a ring in the corner. */
const CHIP_AFTER_MS = 4000;
const CHIP_PX = 48;
const ARTWORK_PX = 36;
/** The dock's own distance from the window's foot (`bottom-6`). */
const DOCK_BOTTOM_PX = 24;
const RAIL_GAP_PX = 12;

/** How far to lift a shrunk download so it sits above the rail's bottom buttons instead of on them. */
function useRailLift(active: boolean): number {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    if (!active) return;
    const measure = () => {
      const end = document.querySelector("[data-rail-end]");
      const top = end?.getBoundingClientRect().top;
      setLift(top ? Math.max(0, window.innerHeight - top - DOCK_BOTTOM_PX + RAIL_GAP_PX) : 0);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [active]);
  return lift;
}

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
  const proxied = useProxiedImageUrl(posterAtWidth(src, ARTWORK_PX));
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

/** A download shrunk to its poster in a progress ring, so it leaves the page's left edge clear. */
function DockChip({ job, fraction }: { job: TitleDownloadProgress; fraction: number | null }) {
  const navigate = useNavigate();
  const proxied = useProxiedImageUrl(posterAtWidth(job.poster, ARTWORK_PX));
  const [broken, setBroken] = useState(false);
  const label = joinIsolated([job.title, job.episodeName, stageText(job)], " · ");
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => navigate("/downloads")}
      className="relative grid h-full w-full place-items-center rounded-full text-chrome-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="absolute inset-0">
        <ProgressRing fraction={job.status === "downloading" ? fraction : null} size={CHIP_PX} />
      </span>
      <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-surface-container-highest text-chrome-neutral-500">
        {proxied && !broken ? <img src={proxied} alt="" onError={() => setBroken(true)} className="h-full w-full object-cover" /> : <Clapperboard size={16} />}
      </span>
    </button>
  );
}

function TitleDockCard({ job }: { job: TitleDownloadProgress }) {
  const actions = useTitleDownloadActions();
  const fraction = jobFraction(job);
  const stopped = job.status === "paused" || job.status === "failed";
  const [settled, setSettled] = useState(false);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const handle = window.setTimeout(() => setSettled(true), CHIP_AFTER_MS);
    return () => clearTimeout(handle);
  }, []);
  // A stopped download waits on the viewer, so it keeps its buttons in view.
  const chip = settled && !held && !stopped;
  // Once shrunk it stays lifted while hovered too, so the opened card doesn't drop out from under the pointer.
  const lift = useRailLift(settled && !stopped);
  const hold = { onMouseEnter: () => setHeld(true), onMouseLeave: () => setHeld(false) };
  if (chip) {
    return (
      <motion.div
        layout
        exit={{ opacity: 0, x: -48 }}
        {...hold}
        style={{ width: CHIP_PX, height: CHIP_PX, marginBottom: lift }}
        className="shrink-0 self-start rounded-full bg-surface-container-high"
      >
        <DockChip job={job} fraction={fraction} />
      </motion.div>
    );
  }
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -48 }}
      {...hold}
      style={settled && !stopped ? { marginBottom: lift } : undefined}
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
